#pragma once

#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <vector>

namespace bitchord::audio {

// Lock-free Single-Producer / Single-Consumer PCM ring buffer with an atomic
// flush-epoch handshake so seeks and skips never race with real-time audio callbacks.
class LockFreePcmRingBuffer {
 public:
  void reset(size_t frameBytes, size_t targetCapacityFrames) {
    frameBytes_ = std::max<size_t>(1, frameBytes);
    size_t frames = std::max<size_t>(256, targetCapacityFrames);
    capBytes_ = frames * frameBytes_;
    buf_.assign(capBytes_, 0);
    writeCursor_.store(0, std::memory_order_relaxed);
    readCursor_.store(0, std::memory_order_relaxed);
    cutCursor_.store(0, std::memory_order_relaxed);
    flushReq_.store(0, std::memory_order_relaxed);
    flushAck_.store(0, std::memory_order_relaxed);
    consumerEpoch_.store(0, std::memory_order_relaxed);
    eof_.store(false, std::memory_order_relaxed);
    streamLost_.store(false, std::memory_order_relaxed);
  }

  size_t capacityBytes() const { return capBytes_; }

  void markStreamLost() {
    streamLost_.store(true, std::memory_order_release);
  }

  bool isStreamLost() const {
    return streamLost_.load(std::memory_order_acquire);
  }

  void markEof(bool eof) {
    eof_.store(eof, std::memory_order_release);
  }

  bool isEof() const {
    return eof_.load(std::memory_order_acquire);
  }

  size_t availableRead() const {
    uint64_t w = writeCursor_.load(std::memory_order_acquire);
    uint64_t r = readCursor_.load(std::memory_order_acquire);
    return w > r ? static_cast<size_t>(w - r) : 0;
  }

  size_t availableWrite() const {
    size_t avail = availableRead();
    return capBytes_ > avail ? (capBytes_ - avail) : 0;
  }

  bool isDrainedAndEof() const {
    return eof_.load(std::memory_order_acquire) && availableRead() == 0;
  }

  // Called by any thread to initiate a seek/skip flush.
  uint64_t requestFlush() {
    return flushReq_.fetch_add(1, std::memory_order_acq_rel) + 1;
  }

  uint64_t pendingFlushEpoch() const {
    return flushReq_.load(std::memory_order_acquire);
  }

  uint64_t ackedFlushEpoch() const {
    return flushAck_.load(std::memory_order_acquire);
  }

  bool isFlushPending() const {
    return flushReq_.load(std::memory_order_acquire) != flushAck_.load(std::memory_order_acquire);
  }

  // Producer acknowledges flush after seeking its decoder and BEFORE writing new post-seek frames.
  void acknowledgeFlushProducer(uint64_t reqEpoch) {
    uint64_t cut = writeCursor_.load(std::memory_order_relaxed);
    cutCursor_.store(cut, std::memory_order_release);
    eof_.store(false, std::memory_order_release);
    flushAck_.store(reqEpoch, std::memory_order_release);
  }

  // Producer-only non-blocking write (returns bytes written up to available space).
  size_t writeSome(const uint8_t* data, size_t len) {
    if (!data || len == 0 || capBytes_ == 0 || streamLost_.load(std::memory_order_acquire)) return 0;
    uint64_t w = writeCursor_.load(std::memory_order_relaxed);
    uint64_t r = readCursor_.load(std::memory_order_acquire);
    size_t used = w > r ? static_cast<size_t>(w - r) : 0;
    size_t freeSpace = capBytes_ > used ? (capBytes_ - used) : 0;
    if (freeSpace == 0) return 0;

    size_t chunk = std::min(len, freeSpace);
    size_t idx = static_cast<size_t>(w % capBytes_);
    size_t first = std::min(chunk, capBytes_ - idx);
    std::memcpy(buf_.data() + idx, data, first);
    if (chunk > first) {
      std::memcpy(buf_.data(), data + first, chunk - first);
    }
    writeCursor_.store(w + chunk, std::memory_order_release);
    return chunk;
  }

  // Real-time consumer-only lock-free read. Never blocks, never allocates, never locks.
  // Respects the atomic flush epoch so stale pre-seek data is skipped cleanly through cutCursor_
  // without ever discarding post-seek samples written after cutCursor_.
  size_t read(uint8_t* out, size_t len) {
    if (!out || len == 0 || capBytes_ == 0 || streamLost_.load(std::memory_order_acquire)) return 0;

    uint64_t req = flushReq_.load(std::memory_order_acquire);
    uint64_t ack = flushAck_.load(std::memory_order_acquire);
    uint64_t cons = consumerEpoch_.load(std::memory_order_relaxed);

    // While a flush is pending and unacknowledged by the producer, drain/zero up to old
    // write cursor or return 0 (silence) cleanly without advancing past new writes.
    if (ack != cons) {
      uint64_t curR = readCursor_.load(std::memory_order_relaxed);
      uint64_t cut = cutCursor_.load(std::memory_order_acquire);
      if (curR < cut) {
        readCursor_.store(cut, std::memory_order_release);
      }
      consumerEpoch_.store(ack, std::memory_order_release);
    }
    if (req != ack) {
      return 0;
    }

    uint64_t r = readCursor_.load(std::memory_order_relaxed);
    uint64_t w = writeCursor_.load(std::memory_order_acquire);
    if (w <= r) return 0;

    size_t avail = static_cast<size_t>(w - r);
    size_t chunk = std::min(len, avail);
    size_t idx = static_cast<size_t>(r % capBytes_);
    size_t first = std::min(chunk, capBytes_ - idx);
    std::memcpy(out, buf_.data() + idx, first);
    if (chunk > first) {
      std::memcpy(out + first, buf_.data(), chunk - first);
    }
    readCursor_.store(r + chunk, std::memory_order_release);
    return chunk;
  }

  // Consumer-side flush catchup when paused/stopped so producer never spins on a full ring.
  void serviceFlushWhenIdle() {
    uint64_t ack = flushAck_.load(std::memory_order_acquire);
    uint64_t cons = consumerEpoch_.load(std::memory_order_relaxed);
    if (ack != cons) {
      uint64_t curR = readCursor_.load(std::memory_order_relaxed);
      uint64_t cut = cutCursor_.load(std::memory_order_acquire);
      if (curR < cut) {
        readCursor_.store(cut, std::memory_order_release);
      }
      consumerEpoch_.store(ack, std::memory_order_release);
    }
  }

 private:
  std::vector<uint8_t> buf_;
  size_t capBytes_ = 0;
  size_t frameBytes_ = 1;

  alignas(64) std::atomic<uint64_t> writeCursor_{0};
  alignas(64) std::atomic<uint64_t> readCursor_{0};
  alignas(64) std::atomic<uint64_t> cutCursor_{0};
  alignas(64) std::atomic<uint64_t> flushReq_{0};
  alignas(64) std::atomic<uint64_t> flushAck_{0};
  alignas(64) std::atomic<uint64_t> consumerEpoch_{0};
  std::atomic<bool> eof_{false};
  std::atomic<bool> streamLost_{false};
};

}  // namespace bitchord::audio
