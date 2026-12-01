terraform {
  required_version = ">= 1.6"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.80" }
    archive = { source = "hashicorp/archive", version = "~> 2.6" }
  }
  # Bucket created by hand (versioned, encrypted, public access blocked).
  backend "s3" {
    bucket = "manasflows-tfstate-533266974660"
    key    = "manasflows.tfstate"
    region = "us-east-1"
  }
}

provider "aws" {
  region = var.region
  default_tags { tags = { project = "manasflows" } }
}
