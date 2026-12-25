mod builder;
mod error;
mod loader;
mod manager;

pub use builder::ModelManagerBuilder;
pub use error::Error;
pub use loader::ModelLoader;
pub use manager::ModelManager;

#[cfg(test)]
mod tests {
    use std::{
        path::Path,
        sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        },
        time::Duration,
    };

    use super::*;

    struct MockModel;

    #[derive(Debug, thiserror::Error)]
    #[error("mock error")]
    struct MockError;

    impl ModelLoader for MockModel {
        type Error = MockError;

        fn load(_path: &Path) -> Result<Self, Self::Error> {
            Ok(MockModel)
        }
    }

    /// Counts how many times the (expensive) load path runs. Only the single
    /// `prewarm_*` test below uses it, so the process-global counter is not
    /// shared with any concurrently-running test.
    static LOAD_COUNT: AtomicUsize = AtomicUsize::new(0);

    struct CountingModel;

    impl ModelLoader for CountingModel {
        type Error = MockError;

        fn load(_path: &Path) -> Result<Self, Self::Error> {
            LOAD_COUNT.fetch_add(1, Ordering::SeqCst);
            Ok(CountingModel)
        }
    }

    /// Separate count/type for the `keep_resident` test so it can run in
    /// parallel with `prewarm_*` without either test seeing the other's loads
    /// in a shared process-global counter.
    static RESIDENT_LOAD_COUNT: AtomicUsize = AtomicUsize::new(0);

    struct ResidentCountingModel;

    impl ModelLoader for ResidentCountingModel {
        type Error = MockError;

        fn load(_path: &Path) -> Result<Self, Self::Error> {
            RESIDENT_LOAD_COUNT.fetch_add(1, Ordering::SeqCst);
            Ok(ResidentCountingModel)
        }
    }

    fn temp_model_path() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join("model-manager-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("{}.bin", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"").unwrap();
        path
    }

    fn build_manager(
        timeout: Duration,
        check_interval: Duration,
        models: &[(&str, std::path::PathBuf)],
    ) -> ModelManager<MockModel> {
        let mut builder = ModelManager::<MockModel>::builder()
            .inactivity_timeout(timeout)
            .check_interval(check_interval);
        for (name, path) in models {
            builder = builder.register(*name, path.clone());
        }
        builder.build()
    }

    #[tokio::test(start_paused = true)]
    async fn idle_model_gets_evicted() {
        let path = temp_model_path();
        let mgr = build_manager(
            Duration::from_millis(100),
            Duration::from_millis(10),
            &[("a", path)],
        );

        let m1 = mgr.get(Some("a")).await.unwrap();
        let m2 = mgr.get(Some("a")).await.unwrap();
        assert!(Arc::ptr_eq(&m1, &m2));

        tokio::time::advance(Duration::from_millis(120)).await;
        tokio::task::yield_now().await;

        let m3 = mgr.get(Some("a")).await.unwrap();
        assert!(!Arc::ptr_eq(&m1, &m3));
    }

    #[tokio::test(start_paused = true)]
    async fn activity_prevents_eviction() {
        let path = temp_model_path();
        let mgr = build_manager(
            Duration::from_millis(100),
            Duration::from_millis(10),
            &[("a", path)],
        );

        let m1 = mgr.get(Some("a")).await.unwrap();

        for _ in 0..5 {
            tokio::time::advance(Duration::from_millis(50)).await;
            tokio::task::yield_now().await;

            let m = mgr.get(Some("a")).await.unwrap();
            assert!(Arc::ptr_eq(&m1, &m));
        }
    }

    #[tokio::test(start_paused = true)]
    async fn access_near_timeout_resets_timer() {
        let path = temp_model_path();
        let mgr = build_manager(
            Duration::from_millis(100),
            Duration::from_millis(10),
            &[("a", path)],
        );

        let m1 = mgr.get(Some("a")).await.unwrap();

        tokio::time::advance(Duration::from_millis(90)).await;
        tokio::task::yield_now().await;

        let m2 = mgr.get(Some("a")).await.unwrap();
        assert!(Arc::ptr_eq(&m1, &m2));

        tokio::time::advance(Duration::from_millis(50)).await;
        tokio::task::yield_now().await;

        let m3 = mgr.get(Some("a")).await.unwrap();
        assert!(Arc::ptr_eq(&m1, &m3));
    }

    /// Lane B1a "warm model" proof: periodic `get(None)` touches (what
    /// `prewarm_fn` issues on the host's 30s cadence, scaled here to the 100ms
    /// timeout) keep the model resident and never re-run the load path; once
    /// the touches stop, the idle model is evicted and the next `get` pays a
    /// fresh load — the exact cost prewarm exists to avoid.
    #[tokio::test(start_paused = true)]
    async fn prewarm_touches_keep_model_resident_and_avoid_reload() {
        LOAD_COUNT.store(0, Ordering::SeqCst);
        let path = temp_model_path();
        let mgr = ModelManager::<CountingModel>::builder()
            .inactivity_timeout(Duration::from_millis(100))
            .check_interval(Duration::from_millis(10))
            .register("a", path)
            .default_model("a")
            .build();

        let warm = mgr.get(None).await.unwrap();
        assert_eq!(LOAD_COUNT.load(Ordering::SeqCst), 1, "initial cold load");

        for _ in 0..5 {
            tokio::time::advance(Duration::from_millis(50)).await;
            tokio::task::yield_now().await;
            let touched = mgr.get(None).await.unwrap();
            assert!(Arc::ptr_eq(&warm, &touched));
        }
        assert_eq!(
            LOAD_COUNT.load(Ordering::SeqCst),
            1,
            "a resident model must never reload while being kept warm"
        );

        // Stop touching: the idle model is evicted, so the next get reloads.
        tokio::time::advance(Duration::from_millis(200)).await;
        tokio::task::yield_now().await;
        let cold = mgr.get(None).await.unwrap();
        assert!(!Arc::ptr_eq(&warm, &cold));
        assert_eq!(
            LOAD_COUNT.load(Ordering::SeqCst),
            2,
            "an evicted model reloads on the next access"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn access_after_timeout_before_monitor_tick_reloads() {
        let path = temp_model_path();
        let mgr = build_manager(
            Duration::from_millis(100),
            Duration::from_secs(60),
            &[("a", path)],
        );

        let m1 = mgr.get(Some("a")).await.unwrap();

        tokio::time::advance(Duration::from_millis(120)).await;
        tokio::task::yield_now().await;

        let m2 = mgr.get(Some("a")).await.unwrap();
        assert!(!Arc::ptr_eq(&m1, &m2));
    }

    /// `keep_resident` (#118): the dedicated STT server must never pay a cold
    /// load again for the life of its service. Even an explicit
    /// `inactivity_timeout` is ignored, and the idle-eviction monitor is not
    /// spawned, so the model stays resident indefinitely and every `get`
    /// returns the same `Arc` without re-running the (expensive) load path.
    #[tokio::test(start_paused = true)]
    async fn keep_resident_never_evicts_and_never_reloads() {
        RESIDENT_LOAD_COUNT.store(0, Ordering::SeqCst);
        let path = temp_model_path();
        // A tiny timeout that *would* evict immediately is deliberately set to
        // prove `keep_resident` wins over it.
        let mgr = ModelManager::<ResidentCountingModel>::builder()
            .inactivity_timeout(Duration::from_millis(1))
            .check_interval(Duration::from_millis(1))
            .keep_resident()
            .register("a", path)
            .default_model("a")
            .build();

        let first = mgr.get(None).await.unwrap();
        assert_eq!(
            RESIDENT_LOAD_COUNT.load(Ordering::SeqCst),
            1,
            "initial cold load"
        );

        // Far beyond both the inactivity timeout and many monitor ticks.
        tokio::time::advance(Duration::from_secs(3600)).await;
        tokio::task::yield_now().await;

        let again = mgr.get(None).await.unwrap();
        assert!(
            Arc::ptr_eq(&first, &again),
            "a resident model must survive an idle gap and be reused"
        );
        assert_eq!(
            RESIDENT_LOAD_COUNT.load(Ordering::SeqCst),
            1,
            "a resident model must never re-run the load path"
        );
    }

    /// The default is unchanged: desktop builds still evict an idle model, so
    /// `keep_resident` is opt-in and cannot silently leak VRAM on the desktop.
    #[tokio::test(start_paused = true)]
    async fn default_manager_still_evicts_idle_models() {
        let path = temp_model_path();
        let mgr = build_manager(
            Duration::from_millis(100),
            Duration::from_millis(10),
            &[("a", path)],
        );

        let m1 = mgr.get(Some("a")).await.unwrap();
        tokio::time::advance(Duration::from_millis(150)).await;
        tokio::task::yield_now().await;

        let m2 = mgr.get(Some("a")).await.unwrap();
        assert!(
            !Arc::ptr_eq(&m1, &m2),
            "the default (non-resident) manager must still evict on idle"
        );
    }
}
