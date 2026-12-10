// PROJECT BAZAAR DAO - PROTOCOL 26.1
// MODULE: SOROBAN RPC TRANSACTION RELAYER

import { 
    Contract, 
    TransactionBuilder, 
    xdr,
    Keypair,
    rpc 
} from '@stellar/stellar-sdk';
import { resolveSorobanRpcUrl, resolveNetworkPassphrase } from './soroban-config';

// Canonical Pi Testnet Soroban RPC configuration
const RPC_ENDPOINT = resolveSorobanRpcUrl();
const NETWORK_PASSPHRASE = resolveNetworkPassphrase();

const rpcClient = new rpc.Server(RPC_ENDPOINT, {
    allowHttp: RPC_ENDPOINT.startsWith('http://'),
});

export async function submitContractCall(
    contractId: string,
    method: string,
    args: xdr.ScVal[],
    signer: Keypair
) {
    try {
        // 1. Initialize Contract
        const contract = new Contract(contractId);
        
        // 2. Fetch latest ledger info for sequence numbers
        const account = await rpcClient.getAccount(signer.publicKey());
        
        // 3. Prepare Transaction
        const tx = new TransactionBuilder(account, {
            fee: "100000",
            networkPassphrase: NETWORK_PASSPHRASE,
        })
        .addOperation(contract.call(method, ...args))
        .setTimeout(30)
        .build();

        // 4. Simulate & Assemble Authorization / Footprint
        const simulated = await rpcClient.simulateTransaction(tx);
        if (rpc.Api.isSimulationError(simulated)) {
            throw new Error(`SOROBAN_SIMULATION_ERROR: ${simulated.error}`);
        }
        const assembled = rpc.assembleTransaction(tx, simulated).build();
        
        // 5. Sign and Send
        assembled.sign(signer);
        const result = await rpcClient.sendTransaction(assembled);
        
        return { success: true, hash: result.hash };
    } catch (error) {
        console.error("MESH RELAYER ERROR:", error);
        return { success: false, error: String(error) };
    }
}