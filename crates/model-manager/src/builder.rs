use std::{collections::HashMap, path::PathBuf, sync::Arc, time::Duration};

use tokio::sync::{Mutex, RwLock, watch};

use crate::{ModelLoader, ModelManager};

const DEFAULT_INACTIVITY_TIMEOUT: Duration = Duration::from_secs(60);
const DEFAULT_CHECK_INTERVAL: Duration = Duration::from_secs(3);

pub(crate) struct DropGuard {
    shutdown_tx: watch::Sender<()>,
}

impl Drop for DropGuard {
    fn drop(&mut self) {
        let _ = self.shutdown_tx.send(());
    }
}

pub struct ModelManagerBuilder<M: ModelLoader> {
    models: HashMap<String, PathBuf>,
    default_model: Option<String>,
    inactivity_timeout: Option<Duration>,
    /// When true the model is loaded once and held until the manager (or the
    /// whole service) is dropped — no idle eviction and no monitor task. The
    /// dedicated STT server wants this: a per-request cold load costs 13-20s
    /// (#118), which dominates short clips and makes the RTF health probe
    /// measure cold-start instead of sustained throughput. Desktop keeps the
    /// default idle eviction to free VRAM between dictations.
    keep_resident: bool,
    check_interval: Option<Duration>,
    _phantom: std::marker::PhantomData<M>,
}

impl<M: ModelLoader> Default for ModelManagerBuilder<M> {
    fn default() -> Self {
        Self {
            models: HashMap::new(),
            default_model: None,
            inactivity_timeout: None,
            keep_resident: false,
            check_interval: None,
            _phantom: std::marker::PhantomData,
        }
    }
}

impl<M: ModelLoader> ModelManagerBuilder<M> {
    pub fn register(mut self, name: impl Into<String>, path: impl Into<PathBuf>) -> Self {
        self.models.insert(name.into(), path.into());
        self
    }

    pub fn default_model(mut self, name: impl Into<String>) -> Self {
        self.default_model = Some(name.into());
        self
    }

    pub fn inactivity_timeout(mut self, timeout: Duration) -> Self {
        self.inactivity_timeout = Some(timeout);
        self
    }

    /// Never evict the model for inactivity: it stays resident until the
    /// manager itself is dropped. Ignores [`Self::inactivity_timeout`] and
    /// spawns no eviction monitor at all.
    pub fn keep_resident(mut self) -> Self {
        self.keep_resident = true;
        self
    }

    pub fn check_interval(mut self, interval: Duration) -> Self {
        self.check_interval = Some(interval);
        self
    }

    pub fn build(self) -> ModelManager<M> {
        let (shutdown_tx, shutdown_rx) = watch::channel(());
        let inactivity_timeout = if self.keep_resident {
            None
        } else {
            Some(
                self.inactivity_timeout
                    .unwrap_or(DEFAULT_INACTIVITY_TIMEOUT),
            )
        };
        let check_interval = self.check_interval.unwrap_or(DEFAULT_CHECK_INTERVAL);

        let manager = ModelManager {
            registry: Arc::new(RwLock::new(self.models)),
            default_model: Arc::new(RwLock::new(self.default_model)),
            active: Arc::new(Mutex::new(None)),
            last_activity: Arc::new(Mutex::new(None)),
            inactivity_timeout,
            _drop_guard: Arc::new(DropGuard { shutdown_tx }),
        };

        match inactivity_timeout {
            Some(_) => manager.spawn_monitor(check_interval, shutdown_rx),
            // Nothing to evict: the monitor would tick forever doing nothing.
            None => drop(shutdown_rx),
        }
        manager
    }
}
