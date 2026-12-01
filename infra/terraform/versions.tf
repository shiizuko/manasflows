terraform {
  required_version = ">= 1.6"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.80" }
    archive = { source = "hashicorp/archive", version = "~> 2.6" }
  }
  # State is local by default. To share it, create a bucket by hand and uncomment:
  # backend "s3" {
  #   bucket = "manasflows-tfstate-<account-id>"
  #   key    = "manasflows.tfstate"
  #   region = "us-east-1"
  # }
}

provider "aws" {
  region = var.region
  default_tags { tags = { project = "manasflows" } }
}
