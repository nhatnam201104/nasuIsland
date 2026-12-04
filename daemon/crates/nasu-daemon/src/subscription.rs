use std::collections::{BTreeMap, BTreeSet};

use nasu_protocol::StreamChannel;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SubscriptionTransition {
    pub channel: StreamChannel,
    pub active_count: usize,
    pub should_start_sampler: bool,
    pub should_stop_sampler: bool,
}

#[derive(Debug, Default)]
pub struct SubscriptionRegistry {
    subscribers: BTreeMap<StreamChannel, BTreeSet<u64>>,
}

impl SubscriptionRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn active_count(&self, channel: StreamChannel) -> usize {
        self.subscribers.get(&channel).map_or(0, BTreeSet::len)
    }

    pub fn is_sampler_running(&self, channel: StreamChannel) -> bool {
        self.active_count(channel) > 0
    }

    pub fn subscribers_for(&self, channel: StreamChannel) -> Vec<u64> {
        self.subscribers
            .get(&channel)
            .map(|set| set.iter().copied().collect())
            .unwrap_or_default()
    }

    pub fn subscribe(&mut self, client_id: u64, channel: StreamChannel) -> SubscriptionTransition {
        let entry = self.subscribers.entry(channel).or_default();
        let previous = entry.len();
        entry.insert(client_id);
        let active_count = entry.len();
        SubscriptionTransition {
            channel,
            active_count,
            should_start_sampler: previous == 0 && active_count == 1,
            should_stop_sampler: false,
        }
    }

    pub fn unsubscribe(
        &mut self,
        client_id: u64,
        channel: StreamChannel,
    ) -> SubscriptionTransition {
        let Some(entry) = self.subscribers.get_mut(&channel) else {
            return SubscriptionTransition {
                channel,
                active_count: 0,
                should_start_sampler: false,
                should_stop_sampler: false,
            };
        };
        let previous = entry.len();
        entry.remove(&client_id);
        let active_count = entry.len();
        if active_count == 0 {
            self.subscribers.remove(&channel);
        }
        SubscriptionTransition {
            channel,
            active_count,
            should_start_sampler: false,
            should_stop_sampler: previous > 0 && active_count == 0,
        }
    }

    pub fn disconnect_client(&mut self, client_id: u64) -> Vec<StreamChannel> {
        let channels: Vec<StreamChannel> = self.subscribers.keys().copied().collect();
        let mut stopped = Vec::new();
        for channel in channels {
            let transition = self.unsubscribe(client_id, channel);
            if transition.should_stop_sampler {
                stopped.push(channel);
            }
        }
        stopped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demand_driven_ref_count_starts_and_stops_sampler() {
        let mut registry = SubscriptionRegistry::new();
        assert_eq!(registry.active_count(StreamChannel::Fft), 0);
        assert!(!registry.is_sampler_running(StreamChannel::Fft));

        let first = registry.subscribe(1, StreamChannel::Fft);
        assert_eq!(first.active_count, 1);
        assert!(first.should_start_sampler);
        assert!(!first.should_stop_sampler);
        assert!(registry.is_sampler_running(StreamChannel::Fft));

        let dup = registry.subscribe(1, StreamChannel::Fft);
        assert_eq!(dup.active_count, 1);
        assert!(!dup.should_start_sampler);

        let second = registry.subscribe(2, StreamChannel::Fft);
        assert_eq!(second.active_count, 2);
        assert!(!second.should_start_sampler);

        let partial = registry.unsubscribe(1, StreamChannel::Fft);
        assert_eq!(partial.active_count, 1);
        assert!(!partial.should_stop_sampler);
        assert!(registry.is_sampler_running(StreamChannel::Fft));

        let final_unsub = registry.unsubscribe(2, StreamChannel::Fft);
        assert_eq!(final_unsub.active_count, 0);
        assert!(final_unsub.should_stop_sampler);
        assert!(!registry.is_sampler_running(StreamChannel::Fft));

        let extra_unsub = registry.unsubscribe(2, StreamChannel::Fft);
        assert_eq!(extra_unsub.active_count, 0);
        assert!(!extra_unsub.should_stop_sampler);
    }

    #[test]
    fn client_disconnect_stops_orphaned_samplers_only() {
        let mut registry = SubscriptionRegistry::new();
        registry.subscribe(10, StreamChannel::Fft);
        registry.subscribe(10, StreamChannel::Pulse);
        registry.subscribe(20, StreamChannel::Pulse);

        let stopped = registry.disconnect_client(10);
        assert_eq!(stopped, vec![StreamChannel::Fft]);
        assert!(!registry.is_sampler_running(StreamChannel::Fft));
        assert!(registry.is_sampler_running(StreamChannel::Pulse));
        assert_eq!(registry.active_count(StreamChannel::Pulse), 1);

        let stopped_last = registry.disconnect_client(20);
        assert_eq!(stopped_last, vec![StreamChannel::Pulse]);
        assert!(!registry.is_sampler_running(StreamChannel::Pulse));
    }
}
