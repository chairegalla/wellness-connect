# The cloud setup

Terraform for AWS in Mumbai (`ap-south-1`), with copies of the backups in Hyderabad (`ap-south-2`). Why it looks like this is in [design decisions 19 and 20](../openspec/changes/add-wellness-hospital-mobile-app/design.md).

**Nothing has been created yet.** The code was checked against a pretended AWS only. The first `plan` with a real account may still find things that only AWS knows.

| Folder     | What it is                                                                              |
| ---------- | --------------------------------------------------------------------------------------- |
| `account/` | Once for each AWS account: the places for the images, and the domain of the API         |
| `app/`     | The environment: network, database, Redis, files, secrets, backend, firewall and alarms |
| `app/envs` | What differs between `dev`, `staging` and `production`                                  |
| `demo/`    | A demo on one small server, with made-up data, for a free account. See its README       |

Passwords and keys are made by Terraform and written to Secrets Manager. They are never in its state or output.

## Before you begin

You need, for each environment:

- An **AWS account of its own**. For production, turn on the region Hyderabad in it. AWS charges from the first day: look at the AWS price calculator before you create anything.
- A **name for the API**, such as `api.dev.example.in`, and someone who can change the domain of the hospital.
- **E-mail addresses** of the people who get the alarms.
- A range of private addresses that the hospital does not use. Ask its IT team, and change `network_range` if needed: later it can only be changed by building everything again.
- Terraform 1.11 or newer, the AWS CLI, signed in to that account, and Docker.

## The first time

Here for `dev`. Put the account, the domain and the addresses into a file `infra/dev.auto.tfvars`, which git ignores:

```hcl
account_id   = "123456789012"
api_domain   = "api.dev.example.in"
alarm_emails = ["someone@example.in"]
```

1. Make the place where Terraform keeps its state:

   ```sh
   B=wellness-dev-terraform-123456789012
   aws s3api create-bucket --bucket $B --region ap-south-1 --create-bucket-configuration LocationConstraint=ap-south-1
   aws s3api put-bucket-versioning --bucket $B --versioning-configuration Status=Enabled
   aws s3api put-public-access-block --bucket $B --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
   ```

2. Set up the account:

   ```sh
   cd infra/account
   terraform init -backend-config=bucket=$B -backend-config=key=account -backend-config=region=ap-south-1 -backend-config=use_lockfile=true
   terraform apply -var-file=../dev.auto.tfvars -var environment=dev
   ```

   It warns that `alarm_emails` is not used here, which is fine.

3. Give the `name_servers` that it prints to whoever manages the domain, to add as NS records for `api.dev.example.in`. **Wait until `nslookup -type=NS api.dev.example.in` shows them**, or step 5 waits for its certificate and gives up.

4. Build the two images and push them. The name of a version can be used once, so take the commit:

   ```sh
   TAG=$(git rev-parse --short HEAD); R=123456789012.dkr.ecr.ap-south-1.amazonaws.com
   aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin $R
   for t in api migrate; do docker build -f backend/Dockerfile --target $t -t $R/wellness-$t:$TAG . && docker push $R/wellness-$t:$TAG; done
   ```

5. Create the environment. Read the plan before you agree:

   ```sh
   cd infra/app
   terraform init -backend-config=bucket=$B -backend-config=key=app -backend-config=region=ap-south-1 -backend-config=use_lockfile=true
   terraform apply -var-file=envs/dev.tfvars -var-file=../dev.auto.tfvars -var image_tag=$TAG
   ```

6. Create the tables, as in "A new version" below. Until then the backend runs but cannot save anything.
7. Everyone in `alarm_emails` gets a message from AWS, and has to confirm it.
8. `curl https://api.dev.example.in/health` should say that it is fine.

## A new version

The tables have to be changed before the new version starts. Build and push the images with a new `TAG`, then, in `infra/app`:

```sh
terraform apply -var-file=envs/dev.tfvars -var-file=../dev.auto.tfvars -var image_tag=$TAG -target=module.service.aws_ecs_task_definition.migrate
```

Start that task once, with the values of `terraform output migration`, and wait until it has stopped with code 0:

```sh
aws ecs run-task --cluster wellness-dev --launch-type FARGATE --task-definition <task_definition> \
  --network-configuration 'awsvpcConfiguration={subnets=[<subnets>],securityGroups=[<security_groups>]}'
```

Then run the same `terraform apply` without `-target`. A version that does not start is taken back by AWS. Task 14.3 makes the pipeline do all this.

## Changing things later

- **Keys of the backend:** [docs/security.md](../docs/security.md#changing-the-key-for-tokens) says how. They are in the secret `wellness-<environment>/app`. The backend reads them when it starts: `aws ecs update-service --cluster wellness-dev --service api --force-new-deployment`, and the same for `worker` if there is one.
- **New passwords** for the database and Redis: raise `credentials_version` by one and apply, then start the services again as above. **Until they have started, the app does not work.**
- **`POLICY_NUMBER_KEY` must never be lost or changed.** Without it, the policy numbers of the patients cannot be read again. Keep a copy of the production key in the safe of the hospital.
- **Deleting an environment:** the buckets and the keys refuse it on purpose (`prevent_destroy`).

## Not here yet

- The VPN to the hospital (task 14.5), the pipeline (14.3), and CloudTrail, GuardDuty and Security Hub (15.10).
- Traces and metrics of the backend (OpenTelemetry) are not collected: there is no collector, and `OTEL_EXPORTER_OTLP_ENDPOINT` is empty. The log and the alarms work without it.
- The backend uses the owner of the database. A user with fewer rights would be safer, and is worth doing before the security test (16.3).

## Checking a change

```sh
terraform fmt -recursive infra
cd infra/app && terraform init -backend=false && terraform validate
terraform test -test-directory=tests/small -var-file=envs/dev.tfvars
terraform test -test-directory=tests/small -var-file=envs/staging.tfvars
terraform test -test-directory=tests/production -var-file=envs/production.tfvars
```

CI does the same for every pull request.
