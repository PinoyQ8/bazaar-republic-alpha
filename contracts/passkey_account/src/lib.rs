#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    symbol_short, Bytes, BytesN, Env, Symbol, Vec,
};

const TOPIC_INIT: Symbol = symbol_short!("PK_INIT");
const TOPIC_ROTATE: Symbol = symbol_short!("PK_ROT");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PasskeyError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidPublicKey = 3,
    ChallengeMismatch = 4,
    EmptyCredentialId = 5,
    InvalidAuthenticatorData = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PasskeyMetadata {
    /// Uncompressed SEC1 secp256r1 (P-256) public key (65 bytes, 0x04 prefix).
    pub public_key: BytesN<65>,
    pub credential_id: Bytes,
    pub key_version: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PasskeySignature {
    /// Raw WebAuthn `authenticatorData` bytes (>= 37 bytes).
    pub authenticator_data: Bytes,
    /// Raw UTF-8 WebAuthn `clientDataJSON` bytes containing `"challenge":"<base64url(payload)>"`.
    pub client_data_json: Bytes,
    /// Normalized 64-byte compact secp256r1 signature (r || s, low-S).
    pub signature: BytesN<64>,
}

#[contracttype]
pub enum DataKey {
    Metadata,
}

/// Encodes a 32-byte payload hash into 43-byte unpadded base64url (RFC 4648 §5)
/// so `__check_auth` can verify WebAuthn `clientDataJSON` challenge binding on-chain.
pub fn encode_base64url_32(input: &[u8; 32]) -> [u8; 43] {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = [0u8; 43];
    let mut i = 0;
    let mut j = 0;

    while i < 30 {
        let b0 = input[i];
        let b1 = input[i + 1];
        let b2 = input[i + 2];
        out[j] = TABLE[(b0 >> 2) as usize];
        out[j + 1] = TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize];
        out[j + 2] = TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize];
        out[j + 3] = TABLE[(b2 & 0x3f) as usize];
        i += 3;
        j += 4;
    }

    // Remaining 2 bytes (input[30], input[31]) -> 3 base64url chars (no '=' padding)
    let b0 = input[30];
    let b1 = input[31];
    out[40] = TABLE[(b0 >> 2) as usize];
    out[41] = TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize];
    out[42] = TABLE[((b1 & 0x0f) << 2) as usize];
    out
}

/// Scans `client_data_json` for the exact 43-byte base64url challenge token.
fn contains_challenge(client_data_json: &Bytes, expected_challenge: &[u8; 43]) -> bool {
    let len = client_data_json.len();
    if len < 43 {
        return false;
    }
    let max_start = len - 43;
    let mut start: u32 = 0;
    while start <= max_start {
        let mut matched = true;
        let mut offset: u32 = 0;
        while offset < 43 {
            if client_data_json.get(start + offset) != Some(expected_challenge[offset as usize]) {
                matched = false;
                break;
            }
            offset += 1;
        }
        if matched {
            return true;
        }
        start += 1;
    }
    false
}

#[contract]
pub struct PasskeyAccountContract;

#[contractimpl]
impl PasskeyAccountContract {
    /// Initializes a non-custodial WebAuthn / Samsung Knox secp256r1 Soroban Smart Account.
    pub fn initialize(
        env: Env,
        public_key: BytesN<65>,
        credential_id: Bytes,
    ) -> Result<PasskeyMetadata, PasskeyError> {
        if env.storage().instance().has(&DataKey::Metadata) {
            return Err(PasskeyError::AlreadyInitialized);
        }
        if public_key.to_array()[0] != 0x04 {
            return Err(PasskeyError::InvalidPublicKey);
        }
        if credential_id.is_empty() {
            return Err(PasskeyError::EmptyCredentialId);
        }

        let meta = PasskeyMetadata {
            public_key,
            credential_id,
            key_version: 1,
        };
        env.storage().instance().set(&DataKey::Metadata, &meta);
        env.events().publish((TOPIC_INIT,), meta.key_version);
        Ok(meta)
    }

    /// Rotates the active passkey public key. Requires self-authorization via `__check_auth`.
    pub fn rotate_key(
        env: Env,
        new_public_key: BytesN<65>,
        new_credential_id: Bytes,
    ) -> Result<PasskeyMetadata, PasskeyError> {
        let mut meta: PasskeyMetadata = env
            .storage()
            .instance()
            .get(&DataKey::Metadata)
            .ok_or(PasskeyError::NotInitialized)?;

        if new_public_key.to_array()[0] != 0x04 {
            return Err(PasskeyError::InvalidPublicKey);
        }
        if new_credential_id.is_empty() {
            return Err(PasskeyError::EmptyCredentialId);
        }

        env.current_contract_address().require_auth();

        meta.public_key = new_public_key;
        meta.credential_id = new_credential_id;
        meta.key_version = meta.key_version.saturating_add(1);

        env.storage().instance().set(&DataKey::Metadata, &meta);
        env.events().publish((TOPIC_ROTATE,), meta.key_version);
        Ok(meta)
    }

    /// Read-only passkey account metadata view.
    pub fn get_key(env: Env) -> Result<PasskeyMetadata, PasskeyError> {
        env.storage()
            .instance()
            .get(&DataKey::Metadata)
            .ok_or(PasskeyError::NotInitialized)
    }
}

#[contractimpl]
impl CustomAccountInterface for PasskeyAccountContract {
    type Signature = PasskeySignature;
    type Error = PasskeyError;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: PasskeySignature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), PasskeyError> {
        let meta: PasskeyMetadata = env
            .storage()
            .instance()
            .get(&DataKey::Metadata)
            .ok_or(PasskeyError::NotInitialized)?;

        // WebAuthn authenticatorData must be at least 37 bytes (rpIdHash[32] + flags[1] + signCount[4])
        if signature.authenticator_data.len() < 37 {
            return Err(PasskeyError::InvalidAuthenticatorData);
        }

        // Verify the Soroban transaction signature payload is bound inside WebAuthn clientDataJSON
        let expected_challenge = encode_base64url_32(&signature_payload.to_array());
        if !contains_challenge(&signature.client_data_json, &expected_challenge) {
            return Err(PasskeyError::ChallengeMismatch);
        }

        // Compute WebAuthn signing message: SHA-256(authenticatorData || SHA-256(clientDataJSON))
        let client_data_hash = env.crypto().sha256(&signature.client_data_json);
        let mut signed_data = signature.authenticator_data.clone();
        signed_data.extend_from_slice(&client_data_hash.to_array());
        let message_hash = env.crypto().sha256(&signed_data);

        // Native Soroban P-256 (secp256r1) verification (panics/traps on invalid signature)
        env.crypto()
            .secp256r1_verify(&meta.public_key, &message_hash, &signature.signature);

        Ok(())
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn base64url_32_matches_rfc4648() {
        // 32 zero bytes -> 43 'A' characters
        let zeros = [0u8; 32];
        assert_eq!(encode_base64url_32(&zeros), [b'A'; 43]);

        // 32 0xFF bytes -> 42 '_' chars + 'w' (1111_1111, 1111_1111 -> 111111=_, 111111=_, 111100=8? Wait: 0b111100 = 60 -> '8')
        let ones = [0xFFu8; 32];
        let encoded = encode_base64url_32(&ones);
        assert_eq!(&encoded[..42], &[b'_'; 42]);
        assert_eq!(encoded[42], b'8');
    }

    #[test]
    fn initialize_validate_and_rotate_key() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(PasskeyAccountContract, ());
        let client = PasskeyAccountContractClient::new(&env, &contract_id);

        // Invalid prefix (0x02 compressed) rejected
        let bad_key = BytesN::from_array(&env, &[0x02; 65]);
        let cred = Bytes::from_slice(&env, b"knox_cred_01");
        assert_eq!(
            client.try_initialize(&bad_key, &cred),
            Err(Ok(PasskeyError::InvalidPublicKey))
        );

        // Valid uncompressed SEC1 key (0x04 prefix) succeeds
        let mut key_bytes = [0x11u8; 65];
        key_bytes[0] = 0x04;
        let pub_key = BytesN::from_array(&env, &key_bytes);

        let meta = client.initialize(&pub_key, &cred);
        assert_eq!(meta.key_version, 1);
        assert_eq!(meta.public_key, pub_key);

        // Double init rejected
        assert_eq!(
            client.try_initialize(&pub_key, &cred),
            Err(Ok(PasskeyError::AlreadyInitialized))
        );

        // Rotate key increments key_version
        let mut key2_bytes = [0x22u8; 65];
        key2_bytes[0] = 0x04;
        let pub_key2 = BytesN::from_array(&env, &key2_bytes);
        let cred2 = Bytes::from_slice(&env, b"knox_cred_02");
        let rotated = client.rotate_key(&pub_key2, &cred2);
        assert_eq!(rotated.key_version, 2);
        assert_eq!(rotated.public_key, pub_key2);
    }

    #[test]
    fn check_auth_rejects_short_auth_data_and_challenge_mismatch() {
        let env = Env::default();
        let contract_id = env.register(PasskeyAccountContract, ());
        let client = PasskeyAccountContractClient::new(&env, &contract_id);

        let mut key_bytes = [0x11u8; 65];
        key_bytes[0] = 0x04;
        let pub_key = BytesN::from_array(&env, &key_bytes);
        let cred = Bytes::from_slice(&env, b"knox_cred_01");
        client.initialize(&pub_key, &cred);

        let payload = env
            .crypto()
            .sha256(&Bytes::from_slice(&env, b"bazaar-test-tx-payload"));
        let contexts = Vec::new(&env);

        // Short authenticator_data (< 37 bytes) rejected
        let bad_auth = PasskeySignature {
            authenticator_data: Bytes::from_slice(&env, &[1u8; 10]),
            client_data_json: Bytes::from_slice(&env, b"{\"type\":\"webauthn.get\"}"),
            signature: BytesN::from_array(&env, &[0u8; 64]),
        };
        let short_res = env.as_contract(&contract_id, || {
            PasskeyAccountContract::__check_auth(env.clone(), payload.clone(), bad_auth, contexts.clone())
        });
        assert_eq!(short_res, Err(PasskeyError::InvalidAuthenticatorData));

        // Mismatched challenge rejected before signature check
        let wrong_challenge = PasskeySignature {
            authenticator_data: Bytes::from_slice(&env, &[0x05u8; 37]),
            client_data_json: Bytes::from_slice(
                &env,
                b"{\"type\":\"webauthn.get\",\"challenge\":\"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\"}",
            ),
            signature: BytesN::from_array(&env, &[0u8; 64]),
        };
        let mismatch_res = env.as_contract(&contract_id, || {
            PasskeyAccountContract::__check_auth(env.clone(), payload, wrong_challenge, contexts)
        });
        assert_eq!(mismatch_res, Err(PasskeyError::ChallengeMismatch));
    }
}
