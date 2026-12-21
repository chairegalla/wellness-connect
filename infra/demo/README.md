# A demo on one server

For trying the app on a free AWS account: the backend, PostgreSQL and Redis on one small server in Mumbai (or the one region a new account allows), with its own `https://` address. **Made-up data only.** It has no spare server, no backups and no firewall in front, and the sign-in codes are in its log. The setup for real patients is in [`infra/app`](../README.md).

It costs about $25 a month (the server, its disk and its address), which the credits of a new account pay. `terraform destroy` removes all of it.

## What you need

- An AWS account, and the AWS CLI signed in to it: `aws login --region ap-south-1`, then `aws sts get-caller-identity` shows the number of the account.
- Terraform 1.11 or newer, Docker Desktop, and Git Bash.

No domain is needed: the address is `<the address of the server, with dashes>.sslip.io`, and Caddy on the server gets the certificate for it.

## Start it

In Git Bash, from the root of the repository:

```sh
cd infra/demo
terraform init
terraform apply -var account_id=123456789012   # your account; read the plan before you agree
# A new account (a "project") may only allow one region, such as us-east-2: add -var region=us-east-2
cd ../..
infra/demo/deploy.sh
```

`deploy.sh` builds the backend, sends it to the server, starts it and checks `/health`. Run it again for each new version. The first time takes some minutes, also for the certificate.

Terraform keeps its state in `infra/demo/terraform.tfstate`, which git ignores. Keep that file: without it, Terraform does not know the server any more.

## Use it

- **The app:** start it with the address of the demo, for example `EXPO_PUBLIC_API_URL=https://13-201-1-2.sslip.io npm run android --workspace mobile`, or scan the QR code with Expo Go on a phone.
- **Sign-in codes:** no SMS is sent. In the AWS console: CloudWatch → Log groups → `/wellness-demo`, or

  ```sh
  aws logs tail /wellness-demo --region <region> --since 10m --filter-pattern '"mock SMS"'
  ```

- **A shell on the server:** EC2 → the server `wellness-demo` → Connect → Session Manager. Everything is in `/opt/wellness`: `sudo docker compose -f /opt/wellness/compose.yaml ps`.

## Stop it

- **For a while:** stop the server in the EC2 console. The disk and the address still cost a little; the data stays.
- **For good:** `terraform destroy` with the same `-var` values in `infra/demo`. The database is deleted with it.
