#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env,
    Symbol,
};

pub const DEFAULT_INACTIVITY_SECS: u64 = 90 * 86_400; // 90 days (Whitepaper v2.1 §7.3)
pub const DEFAULT_GRACE_SECS: u64 = 14 * 86_400; // 14 days
pub const MIN_TIMER_SECS: u64 = 60; // Allows minute-scale Testnet/Academy drills

const TOPIC_INIT: Symbol = symbol_short!("HEIR_INI");
const TOPIC_PING: Symbol = symbol_short!("HEIR_PNG");
const TOPIC_CLAIM: Symbol = symbol_short!("HEIR_CLM");
const TOPIC_VETO: Symbol = symbol_short!("HEIR_VTO");
const TOPIC_FINAL: Symbol = symbol_short!("HEIR_FIN");
const TOPIC_UPDATE: Symbol = symbol_short!("HEIR_UPD");

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum SuccessionError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidHeir = 3,
    InvalidTimer = 4,
    InvalidState = 5,
    InactivityNotElapsed = 6,
    GraceNotElapsed = 7,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum SuccessionStatus {
    FounderActive = 0,
    SuccessionGrace = 1,
    DescendantsActive = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SuccessionConfig {
    pub owner: Address,
    pub heir: Address,
    pub active_authority: Address,
    pub inactivity_secs: u64,
    pub grace_secs: u64,
    pub shard_commitment: BytesN<32>,
    pub last_heartbeat: u64,
    pub grace_ends_at: u64,
    pub status: SuccessionStatus,
}

#[contracttype]
pub enum DataKey {
    Config,
}

#[contract]
pub struct HeirSuccessionContract;

#[contractimpl]
impl HeirSuccessionContract {
    /// Initializes the dead-man's switch succession vault (default 90d inactivity + 14d grace).
    /// Pass `0` for `inactivity_secs` or `grace_secs` to use Whitepaper v2.1 defaults.
    pub fn initialize(
        env: Env,
        owner: Address,
        heir: Address,
        inactivity_secs: u64,
        grace_secs: u64,
        shard_commitment: BytesN<32>,
    ) -> Result<SuccessionConfig, SuccessionError> {
        if env.storage().instance().has(&DataKey::Config) {
            return Err(SuccessionError::AlreadyInitialized);
        }
        if owner == heir {
            return Err(SuccessionError::InvalidHeir);
        }
        owner.require_auth();

        let effective_inactivity = if inactivity_secs == 0 {
            DEFAULT_INACTIVITY_SECS
        } else {
            inactivity_secs
        };
        let effective_grace = if grace_secs == 0 {
            DEFAULT_GRACE_SECS
        } else {
            grace_secs
        };

        if effective_inactivity < MIN_TIMER_SECS || effective_grace < MIN_TIMER_SECS {
            return Err(SuccessionError::InvalidTimer);
        }

        let now = env.ledger().timestamp();
        let cfg = SuccessionConfig {
            owner: owner.clone(),
            heir: heir.clone(),
            active_authority: owner.clone(),
            inactivity_secs: effective_inactivity,
            grace_secs: effective_grace,
            shard_commitment,
            last_heartbeat: now,
            grace_ends_at: 0,
            status: SuccessionStatus::FounderActive,
        };

        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish((TOPIC_INIT, owner), heir);
        Ok(cfg)
    }

    /// Owner proof-of-life ping: resets inactivity countdown and cancels any active grace period.
    pub fn heartbeat(env: Env) -> Result<SuccessionConfig, SuccessionError> {
        let mut cfg = Self::load_config(&env)?;
        if cfg.status == SuccessionStatus::DescendantsActive {
            return Err(SuccessionError::InvalidState);
        }
        cfg.owner.require_auth();

        let now = env.ledger().timestamp();
        cfg.last_heartbeat = now;
        cfg.grace_ends_at = 0;
        cfg.status = SuccessionStatus::FounderActive;

        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish((TOPIC_PING, cfg.owner.clone()), now);
        Ok(cfg)
    }

    /// Heir initiates succession once `inactivity_secs` have elapsed since `last_heartbeat`.
    pub fn initiate_claim(env: Env) -> Result<SuccessionConfig, SuccessionError> {
        let mut cfg = Self::load_config(&env)?;
        if cfg.status != SuccessionStatus::FounderActive {
            return Err(SuccessionError::InvalidState);
        }
        cfg.heir.require_auth();

        let now = env.ledger().timestamp();
        let due_at = cfg.last_heartbeat.saturating_add(cfg.inactivity_secs);
        if now < due_at {
            return Err(SuccessionError::InactivityNotElapsed);
        }

        let grace_ends = now.saturating_add(cfg.grace_secs);
        cfg.status = SuccessionStatus::SuccessionGrace;
        cfg.grace_ends_at = grace_ends;

        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events()
            .publish((TOPIC_CLAIM, cfg.heir.clone()), grace_ends);
        Ok(cfg)
    }

    /// Owner vetoes an active grace-period claim and restores `FounderActive`.
    pub fn veto_claim(env: Env) -> Result<SuccessionConfig, SuccessionError> {
        let mut cfg = Self::load_config(&env)?;
        if cfg.status != SuccessionStatus::SuccessionGrace {
            return Err(SuccessionError::InvalidState);
        }
        cfg.owner.require_auth();

        let now = env.ledger().timestamp();
        cfg.status = SuccessionStatus::FounderActive;
        cfg.last_heartbeat = now;
        cfg.grace_ends_at = 0;

        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events().publish((TOPIC_VETO, cfg.owner.clone()), now);
        Ok(cfg)
    }

    /// Heir finalizes succession after the grace period expires without an owner veto/heartbeat.
    pub fn finalize_succession(env: Env) -> Result<SuccessionConfig, SuccessionError> {
        let mut cfg = Self::load_config(&env)?;
        if cfg.status != SuccessionStatus::SuccessionGrace {
            return Err(SuccessionError::InvalidState);
        }
        cfg.heir.require_auth();

        let now = env.ledger().timestamp();
        if now < cfg.grace_ends_at {
            return Err(SuccessionError::GraceNotElapsed);
        }

        cfg.status = SuccessionStatus::DescendantsActive;
        cfg.active_authority = cfg.heir.clone();

        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events()
            .publish((TOPIC_FINAL, cfg.heir.clone()), now);
        Ok(cfg)
    }

    /// Owner updates the designated heir and Shamir shard commitment while `FounderActive`.
    pub fn update_heir(
        env: Env,
        new_heir: Address,
        new_shard_commitment: BytesN<32>,
    ) -> Result<SuccessionConfig, SuccessionError> {
        let mut cfg = Self::load_config(&env)?;
        if cfg.status != SuccessionStatus::FounderActive {
            return Err(SuccessionError::InvalidState);
        }
        if new_heir == cfg.owner {
            return Err(SuccessionError::InvalidHeir);
        }
        cfg.owner.require_auth();

        cfg.heir = new_heir.clone();
        cfg.shard_commitment = new_shard_commitment;

        env.storage().instance().set(&DataKey::Config, &cfg);
        env.events()
            .publish((TOPIC_UPDATE, cfg.owner.clone()), new_heir);
        Ok(cfg)
    }

    /// Read-only state view for off-chain telemetry and UI dashboards.
    pub fn get_state(env: Env) -> Result<SuccessionConfig, SuccessionError> {
        Self::load_config(&env)
    }

    fn load_config(env: &Env) -> Result<SuccessionConfig, SuccessionError> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(SuccessionError::NotInitialized)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};

    #[test]
    fn full_succession_lifecycle_with_veto_and_finalize() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000);

        let contract_id = env.register(HeirSuccessionContract, ());
        let client = HeirSuccessionContractClient::new(&env, &contract_id);

        let owner = Address::generate(&env);
        let heir = Address::generate(&env);
        let shard = BytesN::from_array(&env, &[0xAB; 32]);

        // 1. Initialize with Testnet minute-scale timers (300s inactivity, 120s grace)
        let init_cfg = client.initialize(&owner, &heir, &300, &120, &shard);
        assert_eq!(init_cfg.status, SuccessionStatus::FounderActive);
        assert_eq!(init_cfg.active_authority, owner);

        // 2. Claim before inactivity period must fail
        let early_claim = client.try_initiate_claim();
        assert_eq!(early_claim, Err(Ok(SuccessionError::InactivityNotElapsed)));

        // 3. Advance past inactivity window -> heir initiates claim
        env.ledger().set_timestamp(1_301);
        let grace_cfg = client.initiate_claim();
        assert_eq!(grace_cfg.status, SuccessionStatus::SuccessionGrace);
        assert_eq!(grace_cfg.grace_ends_at, 1_421);

        // 4. Owner vetoes claim during grace window -> resets to FounderActive
        env.ledger().set_timestamp(1_350);
        let vetoed_cfg = client.veto_claim();
        assert_eq!(vetoed_cfg.status, SuccessionStatus::FounderActive);
        assert_eq!(vetoed_cfg.last_heartbeat, 1_350);
        assert_eq!(vetoed_cfg.grace_ends_at, 0);

        // 5. Advance past new inactivity window -> heir re-claims
        env.ledger().set_timestamp(1_650);
        let grace2 = client.initiate_claim();
        assert_eq!(grace2.status, SuccessionStatus::SuccessionGrace);
        assert_eq!(grace2.grace_ends_at, 1_770);

        // 6. Finalize before grace expires must fail
        env.ledger().set_timestamp(1_769);
        assert_eq!(
            client.try_finalize_succession(),
            Err(Ok(SuccessionError::GraceNotElapsed))
        );

        // 7. Finalize after grace expires -> authority transfers to heir
        env.ledger().set_timestamp(1_770);
        let final_cfg = client.finalize_succession();
        assert_eq!(final_cfg.status, SuccessionStatus::DescendantsActive);
        assert_eq!(final_cfg.active_authority, heir);

        // 8. Owner heartbeat blocked once DescendantsActive
        assert_eq!(client.try_heartbeat(), Err(Ok(SuccessionError::InvalidState)));
    }

    #[test]
    fn defaults_and_heir_rotation() {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(5_000);

        let contract_id = env.register(HeirSuccessionContract, ());
        let client = HeirSuccessionContractClient::new(&env, &contract_id);

        let owner = Address::generate(&env);
        let heir1 = Address::generate(&env);
        let heir2 = Address::generate(&env);
        let shard1 = BytesN::from_array(&env, &[0x11; 32]);
        let shard2 = BytesN::from_array(&env, &[0x22; 32]);

        // Reject owner == heir
        assert_eq!(
            client.try_initialize(&owner, &owner, &0, &0, &shard1),
            Err(Ok(SuccessionError::InvalidHeir))
        );

        // Default 90d / 14d when 0 passed
        let cfg = client.initialize(&owner, &heir1, &0, &0, &shard1);
        assert_eq!(cfg.inactivity_secs, DEFAULT_INACTIVITY_SECS);
        assert_eq!(cfg.grace_secs, DEFAULT_GRACE_SECS);

        // Rotate heir while active
        let updated = client.update_heir(&heir2, &shard2);
        assert_eq!(updated.heir, heir2);
        assert_eq!(updated.shard_commitment, shard2);
    }
}
