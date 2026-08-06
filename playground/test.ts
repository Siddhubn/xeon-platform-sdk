import { NeonSDK } from "../src/index.js";

async function main() {
  const sdk = new NeonSDK();

  const tenant = await sdk.tenants.get(
  "639e4e2bd77f989c07e29e9c6846badd"
    );

    console.log(tenant);
}

main().catch(console.error);