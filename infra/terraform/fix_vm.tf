# The fix VM exists only with fix_runner = "vm". Stopped, it costs its disk; running, its hours.
# It is started when a job is queued and stops itself after 10 idle minutes.

data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id"
}

data "aws_vpc" "default" {
  count   = local.use_vm ? 1 : 0
  default = true
}

resource "aws_sqs_queue" "fix_dead" {
  count                     = local.use_vm ? 1 : 0
  name                      = "${var.name}-fix-dead"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "fix" {
  count = local.use_vm ? 1 : 0
  name  = "${var.name}-fix"
  # Longer than the longest job, so a running job is not handed out twice.
  visibility_timeout_seconds = 5400
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.fix_dead[0].arn, maxReceiveCount = 2 })
}

resource "aws_iam_role" "fix_vm" {
  count = local.use_vm ? 1 : 0
  name  = "${var.name}-fix-vm"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

# Shell access through Session Manager: no SSH key and no open port.
resource "aws_iam_role_policy_attachment" "fix_vm_ssm" {
  count      = local.use_vm ? 1 : 0
  role       = aws_iam_role.fix_vm[0].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# What the agent process gets: the model, nothing else. The VM's own role stays out of its reach.
resource "aws_iam_role" "fix_agent" {
  count = local.use_vm ? 1 : 0
  name  = "${var.name}-fix-agent"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { AWS = aws_iam_role.fix_vm[0].arn }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "fix_agent" {
  count = local.use_vm ? 1 : 0
  role  = aws_iam_role.fix_agent[0].id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [local.st_model]
  })
}

resource "aws_iam_role_policy" "fix_vm" {
  count = local.use_vm ? 1 : 0
  role  = aws_iam_role.fix_vm[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      local.st_secrets,
      { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage"], Resource = aws_sqs_queue.fix[0].arn },
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.artifacts.arn}/worker/*" },
      { Effect = "Allow", Action = "sts:AssumeRole", Resource = aws_iam_role.fix_agent[0].arn },
      {
        Effect    = "Allow"
        Action    = "ec2:StopInstances"
        Resource  = "arn:aws:ec2:${var.region}:${local.account}:instance/*"
        Condition = { StringEquals = { "aws:ResourceTag/Name" = "${var.name}-fix" } }
      },
    ]
  })
}

resource "aws_iam_instance_profile" "fix_vm" {
  count = local.use_vm ? 1 : 0
  name  = "${var.name}-fix-vm"
  role  = aws_iam_role.fix_vm[0].name
}

resource "aws_security_group" "fix_vm" {
  count       = local.use_vm ? 1 : 0
  name        = "${var.name}-fix-vm"
  description = "manasflows fix VM. Nothing comes in; it only calls out."
  vpc_id      = data.aws_vpc.default[0].id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "fix" {
  count                       = local.use_vm ? 1 : 0
  ami                         = data.aws_ssm_parameter.ubuntu.value
  instance_type               = var.fix_instance_type
  iam_instance_profile        = aws_iam_instance_profile.fix_vm[0].name
  vpc_security_group_ids      = [aws_security_group.fix_vm[0].id]
  associate_public_ip_address = true
  tags                        = { Name = "${var.name}-fix" }

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_size = 40
    volume_type = "gp3"
    encrypted   = true
  }
  user_data = templatefile("${path.module}/user_data.sh.tftpl", {
    region       = var.region
    queue_url    = aws_sqs_queue.fix[0].url
    bucket       = local.bucket
    repo         = var.product_repo
    callback_url = "${local.api_base}/fix/result"
    agent_role   = aws_iam_role.fix_agent[0].arn
    fix_model    = var.fix_model
    fast_model   = var.model_fast
  })
  depends_on = [aws_s3_object.worker, aws_iam_role_policy.fix_vm]

  lifecycle {
    # A newer Ubuntu image or the VM stopping itself must not make Terraform rebuild or restart it.
    # A stopped instance has no public IP, which the provider reads as a forced replacement.
    ignore_changes = [ami, user_data, associate_public_ip_address]
  }
}

# A job can arrive while the VM is shutting down, when it cannot be started: check every 5 minutes.
resource "aws_cloudwatch_event_rule" "wake" {
  count               = local.use_vm ? 1 : 0
  name                = "${var.name}-wake-worker"
  schedule_expression = "rate(5 minutes)"
}

resource "aws_cloudwatch_event_target" "wake" {
  count = local.use_vm ? 1 : 0
  rule  = aws_cloudwatch_event_rule.wake[0].name
  arn   = aws_lambda_function.fn["wake-worker"].arn
}

resource "aws_lambda_permission" "wake" {
  count         = local.use_vm ? 1 : 0
  statement_id  = "schedule"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn["wake-worker"].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.wake[0].arn
}
