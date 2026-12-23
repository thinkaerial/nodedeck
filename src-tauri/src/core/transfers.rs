use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

pub const CANCELLED: &str = "transfer cancelled";

/// Cancel flags for the transfers in flight, keyed by the frontend's id.
#[derive(Default)]
pub struct TransferRegistry(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl TransferRegistry {
    pub fn start(&self, id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        self.0.lock().unwrap().insert(id.to_string(), flag.clone());
        flag
    }

    pub fn cancel(&self, id: &str) {
        if let Some(flag) = self.0.lock().unwrap().get(id) {
            flag.store(true, Ordering::Relaxed);
        }
    }

    pub fn finish(&self, id: &str) {
        self.0.lock().unwrap().remove(id);
    }
}
