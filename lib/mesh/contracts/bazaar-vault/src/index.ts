import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}




export const VaultError = {
  1: {message:"NotFound"},
  2: {message:"Unauthorized"},
  3: {message:"InvalidState"},
  4: {message:"TimelockActive"},
  5: {message:"InvalidAmount"},
  6: {message:"Expired"},
  7: {message:"AlreadyExists"},
  8: {message:"TokenNotAllowed"}
}

export type EscrowStatus = {tag: "Locked", values: void} | {tag: "Released", values: void} | {tag: "Disputed", values: void} | {tag: "Refunded", values: void};


export interface VaultEscrowRecord {
  amount: i128;
  consumer: string;
  expires_at: u64;
  muxed_id: Option<u64>;
  protocol_version: u32;
  provider: string;
  status: EscrowStatus;
  token_contract: string;
}



export interface Client {
  /**
   * Construct and simulate a get_vault transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_vault: ({escrow_id}: {escrow_id: string}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a init_admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  init_admin: ({admin}: {admin: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a lock_funds transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  lock_funds: ({escrow_id, token_contract, consumer, provider, amount, duration_secs}: {escrow_id: string, token_contract: string, consumer: string, provider: string, amount: i128, duration_secs: u64}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a refund_funds transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  refund_funds: ({escrow_id, initiator}: {escrow_id: string, initiator: string}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a release_funds transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  release_funds: ({escrow_id, consumer}: {escrow_id: string, consumer: string}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a dispute_escrow transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  dispute_escrow: ({escrow_id, caller}: {escrow_id: string, caller: string}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a resolve_dispute transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  resolve_dispute: ({escrow_id, admin, payout_to}: {escrow_id: string, admin: string, payout_to: string}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a is_token_allowed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  is_token_allowed: ({token_contract}: {token_contract: string}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a lock_funds_muxed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * CAP-84: Locks funds using a MuxedAddress (W...) for provider routing & muxed ID attribution.
   */
  lock_funds_muxed: ({escrow_id, token_contract, consumer, provider_muxed, amount, duration_secs}: {escrow_id: string, token_contract: string, consumer: string, provider_muxed: string, amount: i128, duration_secs: u64}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

  /**
   * Construct and simulate a set_token_allowed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Admin-managed token allowlist: pins approved token contract Addresses rather than Wasm hashes.
   */
  set_token_allowed: ({admin, token_contract, allowed}: {admin: string, token_contract: string, allowed: boolean}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a resolve_dispute_with_pq transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * CAP-87: Resolves a dispute with an additional ML-DSA-65 post-quantum signature guard.
   */
  resolve_dispute_with_pq: ({escrow_id, admin, payout_to, pq_public_key, pq_signature, nonce}: {escrow_id: string, admin: string, payout_to: string, pq_public_key: Buffer, pq_signature: Buffer, nonce: u64}, options?: MethodOptions) => Promise<AssembledTransaction<VaultEscrowRecord>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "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",
        "AAAAAAAAAFxDQVAtODQ6IExvY2tzIGZ1bmRzIHVzaW5nIGEgTXV4ZWRBZGRyZXNzIChXLi4uKSBmb3IgcHJvdmlkZXIgcm91dGluZyAmIG11eGVkIElEIGF0dHJpYnV0aW9uLgAAABBsb2NrX2Z1bmRzX211eGVkAAAABgAAAAAAAAAJZXNjcm93X2lkAAAAAAAAEQAAAAAAAAAOdG9rZW5fY29udHJhY3QAAAAAABMAAAAAAAAACGNvbnN1bWVyAAAAEwAAAAAAAAAOcHJvdmlkZXJfbXV4ZWQAAAAAABQAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAANZHVyYXRpb25fc2VjcwAAAAAAAAYAAAABAAAH0AAAABFWYXVsdEVzY3Jvd1JlY29yZAAAAA==",
        "AAAAAAAAAF5BZG1pbi1tYW5hZ2VkIHRva2VuIGFsbG93bGlzdDogcGlucyBhcHByb3ZlZCB0b2tlbiBjb250cmFjdCBBZGRyZXNzZXMgcmF0aGVyIHRoYW4gV2FzbSBoYXNoZXMuAAAAAAARc2V0X3Rva2VuX2FsbG93ZWQAAAAAAAADAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAADnRva2VuX2NvbnRyYWN0AAAAAAATAAAAAAAAAAdhbGxvd2VkAAAAAAEAAAAA",
        "AAAAAAAAAFVDQVAtODc6IFJlc29sdmVzIGEgZGlzcHV0ZSB3aXRoIGFuIGFkZGl0aW9uYWwgTUwtRFNBLTY1IHBvc3QtcXVhbnR1bSBzaWduYXR1cmUgZ3VhcmQuAAAAAAAAF3Jlc29sdmVfZGlzcHV0ZV93aXRoX3BxAAAAAAYAAAAAAAAACWVzY3Jvd19pZAAAAAAAABEAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAJcGF5b3V0X3RvAAAAAAAAEwAAAAAAAAANcHFfcHVibGljX2tleQAAAAAAA+4AAAegAAAAAAAAAAxwcV9zaWduYXR1cmUAAAPuAAAM7QAAAAAAAAAFbm9uY2UAAAAAAAAGAAAAAQAAB9AAAAARVmF1bHRFc2Nyb3dSZWNvcmQAAAA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    get_vault: this.txFromJSON<VaultEscrowRecord>,
        init_admin: this.txFromJSON<null>,
        lock_funds: this.txFromJSON<VaultEscrowRecord>,
        refund_funds: this.txFromJSON<VaultEscrowRecord>,
        release_funds: this.txFromJSON<VaultEscrowRecord>,
        dispute_escrow: this.txFromJSON<VaultEscrowRecord>,
        resolve_dispute: this.txFromJSON<VaultEscrowRecord>,
        is_token_allowed: this.txFromJSON<boolean>,
        lock_funds_muxed: this.txFromJSON<VaultEscrowRecord>,
        set_token_allowed: this.txFromJSON<null>,
        resolve_dispute_with_pq: this.txFromJSON<VaultEscrowRecord>
  }
}