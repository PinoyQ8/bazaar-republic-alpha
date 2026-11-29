import {
  Horizon,
  Keypair,
  TransactionBuilder,
  Operation,
  TimeoutInfinite,
  StrKey,
} from '@stellar/stellar-sdk';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config();

const HORIZON_URL = process.env.PI_HORIZON_URL || 'https://api.testnet.minepi.com';
const NETWORK_PASSPHRASE = process.env.PI_NETWORK_PASSPHRASE || 'Pi Testnet';
const DEFAULT_VAULT_PUB = 'GB2OSGJYMSUVSRECWDBVEP3F5HQEW2OXFTHPEXRQP2DMBKKVLALSSSRV';
const STARTING_BALANCE_PI = '5.000000';

const server = new Horizon.Server(HORIZON_URL);

async function run() {
  const candidateSeeds = [
    process.env.STELLAR_DEPLOYER_SECRET,
    process.env.APP_WALLET_SEED,
    process.env.STELLAR_VAULT_SEED,
    process.env.OPERATOR_STELLAR_SECRET,
  ]
    .map((s) => (s || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim())
    .filter((s) => StrKey.isValidEd25519SecretSeed(s));

  if (candidateSeeds.length === 0) {
    throw new Error('No valid 56-character S... secret seed found in .env.local or environment.');
  }

  let funderKeypair: Keypair | null = null;
  let funderBalance = 0;

  for (const seed of candidateSeeds) {
    try {
      const kp = Keypair.fromSecret(seed);
      const acc = await server.loadAccount(kp.publicKey());
      const native = acc.balances.find((b: any) => b.asset_type === 'native');
      const bal = native ? parseFloat(native.balance) : 0;
      if (bal > 7.0) {
        funderKeypair = kp;
        funderBalance = bal;
        break;
      }
    } catch {
      // Try next candidate seed
    }
  }

  if (!funderKeypair) {
    throw new Error('No configured deployer/funder account has > 7.0 Test-Pi on Pi Testnet.');
  }

  const victimKeypair = Keypair.random();
  const guardianKeypair = Keypair.random();

  console.log(`🔑 Using Funder: ${funderKeypair.publicKey()} (Balance: ${funderBalance} Pi)`);
  console.log(`⏳ Creating & funding fresh Victim Account (${STARTING_BALANCE_PI} Pi)...`);

  const funderAccount = await server.loadAccount(funderKeypair.publicKey());
  const createTx = new TransactionBuilder(funderAccount, {
    fee: '100000',
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.createAccount({
        destination: victimKeypair.publicKey(),
        startingBalance: STARTING_BALANCE_PI,
      })
    )
    .setTimeout(TimeoutInfinite)
    .build();

  createTx.sign(funderKeypair);
  const res = await server.submitTransaction(createTx);

  console.log('\n================================================================');
  console.log('✅ FRESH RFC-002 TEST KEYS READY FOR /mesh/guardian EXECUTE');
  console.log('================================================================');
  console.log(`Funding Tx Hash              : ${res.hash}`);
  console.log(`Victim Public Key            : ${victimKeypair.publicKey()}`);
  console.log(`Compromised Secret (Signer)  : ${victimKeypair.secret()}`);
  console.log(`Guardian Public Key          : ${guardianKeypair.publicKey()}`);
  console.log(`Guardian Secondary Secret    : ${guardianKeypair.secret()}`);
  console.log(`Cold Recovery Vault Public   : ${DEFAULT_VAULT_PUB}`);
  console.log('================================================================\n');
}

run().catch((err: any) => {
  console.error('🚨 Key minting failed:', err?.response?.data || err.message);
  process.exit(1);
});