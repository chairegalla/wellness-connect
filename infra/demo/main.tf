# A demo on one small server: the backend, PostgreSQL and Redis, with made-up data only. For trying
# the app on a free AWS account. Not for patients: it has no spare server, no backups and no firewall.
# The real setup is in infra/app. How to use this one is in README.md.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

variable "account_id" {
  description = "The AWS account. Terraform stops when it is signed in to another one."
  type        = string
}

variable "region" {
  description = "Mumbai, or the region that a new AWS account (a project) is tied to, such as us-east-2."
  type        = string
  default     = "ap-south-1"
}

variable "instance_type" {
  description = "On the free plan of new accounts: t3.micro, t3.small and some more. t3.micro is too small."
  type        = string
  default     = "t3.small"
}

provider "aws" {
  region              = var.region
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = { Project = "wellness-connect", Environment = "demo", ManagedBy = "terraform" }
  }
}

locals {
  name     = "wellness-demo"
  registry = "${var.account_id}.dkr.ecr.${var.region}.amazonaws.com"
  # A name for the address of the server, without a domain of our own.
  host = "${replace(aws_eip.demo.public_ip, ".", "-")}.sslip.io"
}

resource "aws_ecr_repository" "image" {
  for_each = toset(["api", "migrate"])

  name                 = "${local.name}-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  # `terraform destroy` removes the images too.
  force_delete = true
}

resource "aws_ecr_lifecycle_policy" "image" {
  for_each   = aws_ecr_repository.image
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 5 versions"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 5 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_cloudwatch_log_group" "demo" {
  name              = "/${local.name}"
  retention_in_days = 7
}

# --- The server ---

data "aws_vpc" "default" {
  default = true
}

data "aws_ssm_parameter" "linux" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

# Only the web. There is no SSH: Session Manager opens a shell when one is needed.
resource "aws_security_group" "demo" {
  name        = local.name
  description = "HTTP and HTTPS from everyone"
  vpc_id      = data.aws_vpc.default.id
}

resource "aws_vpc_security_group_ingress_rule" "web" {
  for_each          = toset(["80", "443"])
  security_group_id = aws_security_group.demo.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.demo.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

resource "aws_iam_role" "demo" {
  name = local.name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "demo" {
  for_each = toset([
    "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore",
    "arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryReadOnly",
  ])
  role       = aws_iam_role.demo.name
  policy_arn = each.value
}

resource "aws_iam_role_policy" "logs" {
  role = aws_iam_role.demo.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.demo.arn}:*"
    }]
  })
}

resource "aws_iam_instance_profile" "demo" {
  name = local.name
  role = aws_iam_role.demo.name
}

# Keeps the address, and with it the name, when the server is stopped.
resource "aws_eip" "demo" {
  domain = "vpc"
  tags   = { Name = local.name }
}

resource "aws_instance" "demo" {
  ami                    = data.aws_ssm_parameter.linux.insecure_value
  instance_type          = var.instance_type
  iam_instance_profile   = aws_iam_instance_profile.demo.name
  vpc_security_group_ids = [aws_security_group.demo.id]
  metadata_options {
    http_tokens = "required"
    # Containers do not reach the rights of the server.
    http_put_response_hop_limit = 1
  }
  root_block_device {
    volume_type = "gp3"
    volume_size = 20
    encrypted   = true
  }
  user_data = templatefile("${path.module}/server/setup.sh", {
    compose  = file("${path.module}/server/compose.yaml")
    update   = file("${path.module}/server/update.sh")
    registry = local.registry
    region   = var.region
    host     = local.host
  })
  user_data_replace_on_change = true
  tags                        = { Name = local.name }
  lifecycle {
    # A new version of Amazon Linux would replace the server, and its data with it.
    ignore_changes = [ami]
  }
}

resource "aws_eip_association" "demo" {
  instance_id   = aws_instance.demo.id
  allocation_id = aws_eip.demo.id
}

output "api_url" {
  value = "https://${local.host}"
}

output "instance_id" {
  value = aws_instance.demo.id
}

output "region" {
  value = var.region
}

output "registry" {
  value = local.registry
}
