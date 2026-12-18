#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <windows.h>
#include <objbase.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "pcm_format.hpp"
#include "ring_buffer.hpp"

namespace bitchord::audio {

// ---- Clean-Room Steinberg ASIO 2.x COM ABI (zero SDK files) ------------------

#pragma pack(push, 4)

using ASIOBool = long;
using ASIOError = long;
using ASIOSampleRate = double;
using ASIOSampleType = long;

constexpr ASIOBool ASIOFalse = 0;
constexpr ASIOBool ASIOTrue = 1;

constexpr ASIOError ASE_OK = 0;
constexpr ASIOError ASE_SUCCESS = 0x3f480001L;
constexpr ASIOError ASE_NotPresent = -1000;
constexpr ASIOError ASE_HWMalfunction = -999;
constexpr ASIOError ASE_InvalidParameter = -998;
constexpr ASIOError ASE_InvalidMode = -997;
constexpr ASIOError ASE_SPNotAdvancing = -996;
constexpr ASIOError ASE_NoClock = -995;
constexpr ASIOError ASE_NoMemory = -994;

// ASIOSampleType enum values from Steinberg ASIO 2.x spec
constexpr ASIOSampleType kAsioStInt16MSB = 0;
constexpr ASIOSampleType kAsioStInt24MSB = 1;
constexpr ASIOSampleType kAsioStInt32MSB = 2;
constexpr ASIOSampleType kAsioStFloat32MSB = 3;
constexpr ASIOSampleType kAsioStFloat64MSB = 4;
constexpr ASIOSampleType kAsioStInt32MSB16 = 8;
constexpr ASIOSampleType kAsioStInt32MSB18 = 9;
constexpr ASIOSampleType kAsioStInt32MSB20 = 10;
constexpr ASIOSampleType kAsioStInt32MSB24 = 11;
constexpr ASIOSampleType kAsioStInt16LSB = 16;
constexpr ASIOSampleType kAsioStInt24LSB = 17;
constexpr ASIOSampleType kAsioStInt32LSB = 18;
constexpr ASIOSampleType kAsioStFloat32LSB = 19;
constexpr ASIOSampleType kAsioStFloat64LSB = 20;
constexpr ASIOSampleType kAsioStInt32LSB16 = 24;
constexpr ASIOSampleType kAsioStInt32LSB18 = 25;
constexpr ASIOSampleType kAsioStInt32LSB20 = 26;
constexpr ASIOSampleType kAsioStInt32LSB24 = 27;

// asioMessage selectors
constexpr long kAsioSelectorSupported = 1;
constexpr long kAsioEngineVersion = 2;
constexpr long kAsioResetRequest = 3;
constexpr long kAsioBufferSizeChange = 4;
constexpr long kAsioResyncRequest = 5;
constexpr long kAsioLatenciesChanged = 6;
constexpr long kAsioSupportsTimeInfo = 7;
constexpr long kAsioSupportsTimeCode = 8;

struct ASIOSamples {
  unsigned long hi;
  unsigned long lo;
};

struct ASIOTimeStamp {
  unsigned long hi;
  unsigned long lo;
};

struct ASIODriverInfo {
  long asioVersion;
  long driverVersion;
  char name[32];
  char errorMessage[124];
  void* sysRef;
};

struct ASIOBufferInfo {
  ASIOBool isInput;
  long channelNum;
  void* buffers[2];
};

struct ASIOChannelInfo {
  long channel;
  ASIOBool isInput;
  ASIOBool isActive;
  long channelGroup;
  ASIOSampleType type;
  char name[32];
};

struct ASIOClockSource {
  long index;
  long associatedChannel;
  long associatedGroup;
  ASIOBool isCurrentSource;
  char name[32];
};

struct ASIOTimeCode {
  double speed;
  ASIOSamples timeCodeSamples;
  unsigned long flags;
  char future[64];
};

struct ASIOTimeInfo {
  double speed;
  ASIOTimeStamp systemTime;
  ASIOSamples samplePosition;
  ASIOSampleRate sampleRate;
  unsigned long flags;
  char reserved[12];
};

struct ASIOTime {
  long reserved[4];
  ASIOTimeInfo timeInfo;
  ASIOTimeCode timeCode;
};

struct ASIOCallbacks {
  void (*bufferSwitch)(long doubleBufferIndex, ASIOBool directProcess);
  void (*sampleRateDidChange)(ASIOSampleRate sRate);
  long (*asioMessage)(long selector, long value, void* message, double* opt);
  ASIOTime* (*bufferSwitchTimeInfo)(ASIOTime* params, long doubleBufferIndex, ASIOBool directProcess);
};

// 24-slot IASIO COM interface (slots 0..2 from IUnknown, slots 3..23 below)
struct IASIO : public IUnknown {
  virtual ASIOBool init(void* sysHandle) = 0;                                                     // slot 3
  virtual void getDriverName(char* name) = 0;                                                     // slot 4
  virtual long getDriverVersion() = 0;                                                            // slot 5
  virtual void getErrorMessage(char* string) = 0;                                                 // slot 6
  virtual ASIOError start() = 0;                                                                  // slot 7
  virtual ASIOError stop() = 0;                                                                   // slot 8
  virtual ASIOError getChannels(long* numInputChannels, long* numOutputChannels) = 0;             // slot 9
  virtual ASIOError getLatencies(long* inputLatency, long* outputLatency) = 0;                    // slot 10
  virtual ASIOError getBufferSize(long* minSize, long* maxSize, long* preferredSize, long* gran) = 0;  // slot 11
  virtual ASIOError canSampleRate(ASIOSampleRate sampleRate) = 0;                                 // slot 12
  virtual ASIOError getSampleRate(ASIOSampleRate* sampleRate) = 0;                                // slot 13
  virtual ASIOError setSampleRate(ASIOSampleRate sampleRate) = 0;                                 // slot 14
  virtual ASIOError getClockSources(ASIOClockSource* clocks, long* numSources) = 0;               // slot 15
  virtual ASIOError setClockSource(long reference) = 0;                                           // slot 16
  virtual ASIOError getSamplePosition(ASIOSamples* sPos, ASIOTimeStamp* tStamp) = 0;              // slot 17
  virtual ASIOError getChannelInfo(ASIOChannelInfo* info) = 0;                                    // slot 18
  virtual ASIOError createBuffers(ASIOBufferInfo* infos, long numChannels, long bufSize, ASIOCallbacks* cb) = 0;  // slot 19
  virtual ASIOError disposeBuffers() = 0;                                                         // slot 20
  virtual ASIOError controlPanel() = 0;                                                           // slot 21
  virtual ASIOError future(long selector, void* opt) = 0;                                         // slot 22
  virtual ASIOError outputReady() = 0;                                                            // slot 23
};

#pragma pack(pop)

inline bool IsAsioOk(ASIOError err) {
  return err == ASE_OK || err == ASE_SUCCESS;
}

inline bool AsioSampleTypeToWireFormat(ASIOSampleType st, WireSampleFormat& out) {
  switch (st) {
    case kAsioStInt16MSB: out = WireSampleFormat::I16BE; return true;
    case kAsioStInt24MSB: out = WireSampleFormat::I24BE; return true;
    case kAsioStInt32MSB: out = WireSampleFormat::I32BE; return true;
    case kAsioStFloat32MSB: out = WireSampleFormat::F32BE; return true;
    case kAsioStFloat64MSB: out = WireSampleFormat::F64BE; return true;
    case kAsioStInt32MSB16: out = WireSampleFormat::I32Msb16; return true;
    case kAsioStInt32MSB18: out = WireSampleFormat::I32Msb18; return true;
    case kAsioStInt32MSB20: out = WireSampleFormat::I32Msb20; return true;
    case kAsioStInt32MSB24: out = WireSampleFormat::I32Msb24; return true;
    case kAsioStInt16LSB: out = WireSampleFormat::I16; return true;
    case kAsioStInt24LSB: out = WireSampleFormat::I24; return true;
    case kAsioStInt32LSB: out = WireSampleFormat::I32; return true;
    case kAsioStFloat32LSB: out = WireSampleFormat::F32; return true;
    case kAsioStFloat64LSB: out = WireSampleFormat::F64; return true;
    case kAsioStInt32LSB16: out = WireSampleFormat::I32Lsb16; return true;
    case kAsioStInt32LSB18: out = WireSampleFormat::I32Lsb18; return true;
    case kAsioStInt32LSB20: out = WireSampleFormat::I32Lsb20; return true;
    case kAsioStInt32LSB24: out = WireSampleFormat::I32Lsb24; return true;
    default: return false;
  }
}

// Pure buffer-size selection per ASIO specification with fallback candidate generation.
inline std::vector<long> PickAsioBufferSizeCandidates(long minSize, long maxSize, long prefSize, long granularity) {
  long lo = minSize <= 0 ? 32 : minSize;
  long hi = maxSize < lo ? (maxSize > 0 ? maxSize : std::max<long>(lo, 4096)) : maxSize;
  if (hi < 32 && maxSize > 0) hi = maxSize;
  if (lo > hi) lo = hi;

  std::vector<long> out;
  auto pushUnique = [&](long v) {
    if (v <= 0) return;
    if (maxSize > 0 && v > maxSize) return;
    if (minSize > 0 && v < minSize) return;
    if (v < 32 && minSize <= 0) return;
    if (std::find(out.begin(), out.end(), v) == out.end()) out.push_back(v);
  };

  // 1. Honor pref if inside [max(16, min), max]
  long prefMinFloor = std::max<long>(16, minSize);
  if (prefSize >= prefMinFloor && (maxSize <= 0 || prefSize <= maxSize)) {
    pushUnique(prefSize);
  }

  // 2. Step powers of two (gran == -1) or linear steps (gran > 0)
  std::vector<long> validSteps;
  if (granularity == -1) {
    long p = 16;
    while (p <= hi && p <= 65536) {
      if (p >= lo) validSteps.push_back(p);
      p *= 2;
    }
  } else if (granularity > 0) {
    long start = minSize > 0 ? minSize : 32;
    if (start < 32 && minSize <= 0) {
      long k = (32 - start + granularity - 1) / granularity;
      start += k * granularity;
    }
    for (long cur = start; cur <= hi && validSteps.size() < 512; cur += granularity) {
      if (cur >= lo) validSteps.push_back(cur);
    }
  }

  if (!validSteps.empty()) {
    long target = (prefSize >= lo && prefSize <= hi) ? prefSize : 512;
    long best = validSteps.front();
    long bestDist = std::abs(best - target);
    for (long cand : validSteps) {
      long d = std::abs(cand - target);
      if (d < bestDist) {
        best = cand;
        bestDist = d;
      }
    }
    pushUnique(best);
  }

  if (prefSize > 0) pushUnique(std::clamp(prefSize, lo, hi));
  pushUnique(lo);
  if (out.empty()) out.push_back(std::max<long>(32, std::min<long>(256, hi > 0 ? hi : 256)));
  return out;
}

inline long PickAsioBufferSize(long minSize, long maxSize, long prefSize, long granularity) {
  auto cands = PickAsioBufferSizeCandidates(minSize, maxSize, prefSize, granularity);
  return cands.empty() ? 256 : cands.front();
}

struct AsioDriverRecord {
  std::string id;        // "asio:<keyName>"
  std::string keyName;   // registry subkey under HKLM\SOFTWARE\ASIO
  std::string name;      // human-readable Description (or keyName)
  std::string clsidStr;  // "{...}"
  CLSID clsid{};
};

inline std::string AsioFriendlyError(ASIOError err, IASIO* iasio, const char* context) {
  if (iasio) {
    char msg[128]{};
    iasio->getErrorMessage(msg);
    msg[123] = '\0';
    std::string trimmed(msg);
    while (!trimmed.empty() && (trimmed.back() == ' ' || trimmed.back() == '\r' || trimmed.back() == '\n')) {
      trimmed.pop_back();
    }
    if (!trimmed.empty()) return trimmed;
  }
  switch (err) {
    case ASE_NotPresent:
      return std::string(context) + ": ASIO device not present (-1000)";
    case ASE_HWMalfunction:
      return std::string(context) + ": ASIO hardware error (-999)";
    case ASE_InvalidParameter:
      return std::string(context) + ": ASIO invalid parameter (-998)";
    case ASE_InvalidMode:
      return std::string(context) + ": ASIO unsupported sample rate or format (-997)";
    case ASE_NoClock:
      return std::string(context) + ": ASIO driver reported no clock (-995)";
    case ASE_NoMemory:
      return std::string(context) + ": ASIO out of memory (-994)";
    default:
      return std::string(context) + " (" + std::to_string(err) + ")";
  }
}

// Cached HKLM\SOFTWARE\ASIO discovery
class AsioDiscoveryCache {
 public:
  static std::vector<AsioDriverRecord> list(bool forceRefresh, bool hardwareBusy) {
    std::lock_guard<std::mutex> lk(mu());
    if (populated() && (!forceRefresh || hardwareBusy)) {
      return cached();
    }
    if (hardwareBusy && !populated()) {
      // Do not disturb hardware while an exclusive/ASIO stream owns it unless already cached.
      return {};
    }
    std::vector<AsioDriverRecord> found;
    HKEY root = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\ASIO", 0, KEY_READ | KEY_WOW64_64KEY, &root) == ERROR_SUCCESS) {
      wchar_t subName[256]{};
      for (DWORD idx = 0;; ++idx) {
        DWORD nameLen = 256;
        LONG res = RegEnumKeyExW(root, idx, subName, &nameLen, nullptr, nullptr, nullptr, nullptr);
        if (res == ERROR_NO_MORE_ITEMS) break;
        if (res != ERROR_SUCCESS) continue;

        HKEY subKey = nullptr;
        if (RegOpenKeyExW(root, subName, 0, KEY_READ | KEY_WOW64_64KEY, &subKey) != ERROR_SUCCESS) continue;

        wchar_t clsidBuf[128]{};
        DWORD clsidSize = sizeof(clsidBuf);
        DWORD clsidType = 0;
        LONG clsidOk = RegQueryValueExW(subKey, L"CLSID", nullptr, &clsidType, reinterpret_cast<LPBYTE>(clsidBuf), &clsidSize);

        wchar_t descBuf[256]{};
        DWORD descSize = sizeof(descBuf);
        DWORD descType = 0;
        LONG descOk = RegQueryValueExW(subKey, L"Description", nullptr, &descType, reinterpret_cast<LPBYTE>(descBuf), &descSize);
        RegCloseKey(subKey);

        if (clsidOk != ERROR_SUCCESS || (clsidType != REG_SZ && clsidType != REG_EXPAND_SZ)) continue;
        CLSID clsid{};
        if (FAILED(CLSIDFromString(clsidBuf, &clsid))) continue;

        auto toUtf8 = [](const wchar_t* w) -> std::string {
          if (!w || !*w) return {};
          int bytes = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
          if (bytes <= 1) return {};
          std::string out(static_cast<size_t>(bytes - 1), '\0');
          WideCharToMultiByte(CP_UTF8, 0, w, -1, out.data(), bytes, nullptr, nullptr);
          return out;
        };

        std::string keyUtf8 = toUtf8(subName);
        if (keyUtf8.empty()) continue;
        std::string descUtf8 = (descOk == ERROR_SUCCESS && (descType == REG_SZ || descType == REG_EXPAND_SZ)) ? toUtf8(descBuf) : "";
        if (descUtf8.empty()) descUtf8 = keyUtf8;

        AsioDriverRecord rec;
        rec.id = "asio:" + keyUtf8;
        rec.keyName = keyUtf8;
        rec.name = descUtf8;
        rec.clsidStr = toUtf8(clsidBuf);
        rec.clsid = clsid;
        found.push_back(std::move(rec));
      }
      RegCloseKey(root);
    }

    cached() = found;
    populated() = true;
    return found;
  }

  static bool findById(const std::string& id, AsioDriverRecord& out, bool forceRefresh = false) {
    auto all = list(forceRefresh, false);
    for (const auto& r : all) {
      if (_stricmp(r.id.c_str(), id.c_str()) == 0 || _stricmp(r.keyName.c_str(), id.c_str()) == 0) {
        out = r;
        return true;
      }
    }
    return false;
  }

 private:
  static std::mutex& mu() {
    static auto* m = new std::mutex();
    return *m;
  }
  static std::vector<AsioDriverRecord>& cached() {
    static auto* v = new std::vector<AsioDriverRecord>();
    return *v;
  }
  static bool& populated() {
    static bool p = false;
    return p;
  }
};

// Forward declaration for trampoline table
class AsioOutputBackend;

struct AsioSlotContext {
  std::atomic<bool> occupied{false};
  std::atomic<bool> stopping{false};
  std::atomic<bool> inSwitch{false};
  std::atomic<uint32_t> activeCallbacks{0};
  std::atomic<AsioOutputBackend*> owner{nullptr};
};

inline constexpr size_t kMaxAsioSlots = 16;

inline std::array<AsioSlotContext, kMaxAsioSlots>& AsioSlotTable() {
  // Heap-allocated and intentionally never destroyed at DllMain exit.
  static auto* table = new std::array<AsioSlotContext, kMaxAsioSlots>();
  return *table;
}

class AsioOutputBackend : public std::enable_shared_from_this<AsioOutputBackend> {
 public:
  struct OpenConfig {
    AsioDriverRecord driver;
    uint32_t srcRate = 44100;
    uint32_t srcChannels = 2;
    SourceSampleFormat srcFmt = SourceSampleFormat::I16;
    LockFreePcmRingBuffer* ring = nullptr;
    std::atomic<bool>* paused = nullptr;
    std::atomic<bool>* stopRequested = nullptr;
    std::atomic<bool>* ended = nullptr;
    std::atomic<bool>* deviceLost = nullptr;
    std::atomic<uint64_t>* framesRendered = nullptr;
    std::atomic<uint64_t>* framesAudible = nullptr;
    std::atomic<LONGLONG>* clockSampleQpc = nullptr;
    std::atomic<bool>* clockFlowing = nullptr;
    std::atomic<double>* gain = nullptr;
    std::string* errorOut = nullptr;
  };

  struct OpenResult {
    bool ok = false;
    uint32_t outputSampleRateHz = 0;
    uint32_t outputChannels = 0;
    uint32_t outputBitDepth = 0;
    uint32_t outputContainerBits = 0;
    std::string wireFormatName;
    uint32_t bufferFrames = 0;
    double latencyMs = 0.0;
    bool resampled = false;
    bool channelRemixed = false;
    std::string error;
  };

  ~AsioOutputBackend() {
    close(false);
    if (staWakeEvent_) {
      CloseHandle(staWakeEvent_);
      staWakeEvent_ = nullptr;
    }
  }

  bool openAndStart(const OpenConfig& cfg, OpenResult& resOut);
  void close(bool processExiting);
  bool isResetRequested() const { return resetRequested_.load(std::memory_order_acquire); }
  bool isActive() const { return started_.load(std::memory_order_acquire); }
  const std::string& activeDriverId() const { return cfg_.driver.id; }
  void triggerActiveControlPanel() {
    controlPanelPending_.store(true, std::memory_order_release);
    if (staWakeEvent_) SetEvent(staWakeEvent_);
  }

  // Safe modal ASIOControlPanel() runner
  static bool openControlPanel(const AsioDriverRecord& driver, AsioOutputBackend* activeSession, std::string& errOut);
  static void beginShutdownPanels() { panelState().store(2, std::memory_order_release); }

  void handleBufferSwitch(long doubleBufferIndex);
  void handleSampleRateChanged(double sRate);
  long handleAsioMessage(long selector, long value, void* message, double* opt);

 private:
  static std::atomic<int>& panelState() {
    static auto* s = new std::atomic<int>(0);  // 0=IDLE, 1=OPEN, 2=STOPPING
    return *s;
  }

  void fillDriverSilence(long doubleBufferIndex);

  OpenConfig cfg_{};
  int slotIndex_ = -1;
  std::thread staThread_;
  HANDLE staWakeEvent_ = nullptr;
  HWND staHwnd_ = nullptr;
  IASIO* iasio_ = nullptr;
  bool comInitialized_ = false;

  std::vector<ASIOBufferInfo> bufferInfos_;
  std::vector<WireSampleFormat> channelFormats_;
  uint32_t outChannels_ = 0;
  uint32_t outRate_ = 0;
  long bufferFrames_ = 0;
  long outLatencyFrames_ = 0;
  bool supportsOutputReady_ = false;
  bool resampled_ = false;
  bool channelRemixed_ = false;
  WindowedSincResampler resampler_;
  std::vector<uint8_t> ringScratch_;
  std::vector<uint8_t> resampledScratch_;
  std::vector<void*> activeChannelPtrs_;

  std::atomic<bool> started_{false};
  std::atomic<bool> staQuit_{false};
  std::atomic<bool> resetRequested_{false};
  std::atomic<bool> buffersCreated_{false};
  LARGE_INTEGER qpcFreq_{};

  std::atomic<bool> controlPanelPending_{false};
  std::atomic<bool> controlPanelInModal_{false};
};

// N-slot static C trampoline table
template <size_t Slot>
struct AsioSlotTrampoline {
  static void BufferSwitch(long doubleBufferIndex, ASIOBool) {
    auto& ctx = AsioSlotTable()[Slot];
    ctx.activeCallbacks.fetch_add(1, std::memory_order_acq_rel);
    if (!ctx.stopping.load(std::memory_order_acquire)) {
      if (!ctx.inSwitch.exchange(true, std::memory_order_acq_rel)) {
        auto* owner = ctx.owner.load(std::memory_order_acquire);
        if (owner) owner->handleBufferSwitch(doubleBufferIndex);
        ctx.inSwitch.store(false, std::memory_order_release);
      }
    }
    ctx.activeCallbacks.fetch_sub(1, std::memory_order_acq_rel);
  }

  static ASIOTime* BufferSwitchTimeInfo(ASIOTime* params, long doubleBufferIndex, ASIOBool directProcess) {
    BufferSwitch(doubleBufferIndex, directProcess);
    return params;
  }

  static void SampleRateDidChange(ASIOSampleRate sRate) {
    auto& ctx = AsioSlotTable()[Slot];
    ctx.activeCallbacks.fetch_add(1, std::memory_order_acq_rel);
    if (!ctx.stopping.load(std::memory_order_acquire)) {
      auto* owner = ctx.owner.load(std::memory_order_acquire);
      if (owner) owner->handleSampleRateChanged(sRate);
    }
    ctx.activeCallbacks.fetch_sub(1, std::memory_order_acq_rel);
  }

  static long AsioMessage(long selector, long value, void* message, double* opt) {
    auto& ctx = AsioSlotTable()[Slot];
    ctx.activeCallbacks.fetch_add(1, std::memory_order_acq_rel);
    long result = 0;
    if (!ctx.stopping.load(std::memory_order_acquire)) {
      auto* owner = ctx.owner.load(std::memory_order_acquire);
      if (owner) result = owner->handleAsioMessage(selector, value, message, opt);
    }
    ctx.activeCallbacks.fetch_sub(1, std::memory_order_acq_rel);
    return result;
  }
};

template <size_t... Is>
inline void PopulateSlotCallbacksImpl(int slot, ASIOCallbacks& cb, std::index_sequence<Is...>) {
  using FnPair = ASIOCallbacks;
  static const std::array<FnPair, sizeof...(Is)> kTable = {{
      ASIOCallbacks{
          &AsioSlotTrampoline<Is>::BufferSwitch,
          &AsioSlotTrampoline<Is>::SampleRateDidChange,
          &AsioSlotTrampoline<Is>::AsioMessage,
          &AsioSlotTrampoline<Is>::BufferSwitchTimeInfo,
      }...
  }};
  cb = kTable[static_cast<size_t>(slot)];
}

inline void PopulateSlotCallbacks(int slot, ASIOCallbacks& cb) {
  PopulateSlotCallbacksImpl(slot, cb, std::make_index_sequence<kMaxAsioSlots>{});
}

inline void AsioOutputBackend::fillDriverSilence(long doubleBufferIndex) {
  if (doubleBufferIndex < 0 || doubleBufferIndex > 1) return;
  for (uint32_t c = 0; c < outChannels_; ++c) {
    if (c >= bufferInfos_.size() || c >= channelFormats_.size()) break;
    void* buf = bufferInfos_[c].buffers[doubleBufferIndex];
    if (!buf) continue;
    size_t bytes = static_cast<size_t>(bufferFrames_) * WireContainerBytes(channelFormats_[c]);
    std::memset(buf, 0, bytes);
  }
}

inline void AsioOutputBackend::handleSampleRateChanged(double sRate) {
  long rounded = std::lround(sRate);
  if (rounded <= 0 || static_cast<uint32_t>(rounded) == outRate_) {
    return;  // Ignore spurious rate callbacks matching the active rate
  }
  resetRequested_.store(true, std::memory_order_release);
}

inline long AsioOutputBackend::handleAsioMessage(long selector, long value, void*, double*) {
  switch (selector) {
    case kAsioSelectorSupported:
      switch (value) {
        case kAsioEngineVersion:
        case kAsioResetRequest:
        case kAsioBufferSizeChange:
        case kAsioResyncRequest:
        case kAsioLatenciesChanged:
        case kAsioSupportsTimeInfo:
          return 1;
        default:
          return 0;
      }
    case kAsioEngineVersion:
      return 2;
    case kAsioResetRequest:
    case kAsioBufferSizeChange:
      resetRequested_.store(true, std::memory_order_release);
      if (cfg_.deviceLost) cfg_.deviceLost->store(true, std::memory_order_release);
      return 1;
    case kAsioResyncRequest:
    case kAsioLatenciesChanged:
    case kAsioSupportsTimeInfo:
      return 1;
    default:
      return 0;
  }
}

inline void AsioOutputBackend::handleBufferSwitch(long doubleBufferIndex) {
  if (doubleBufferIndex < 0 || doubleBufferIndex > 1 || !started_.load(std::memory_order_acquire)) {
    fillDriverSilence(doubleBufferIndex);
    if (supportsOutputReady_ && iasio_) iasio_->outputReady();
    return;
  }
  if (!cfg_.ring || cfg_.ring->isStreamLost() ||
      (cfg_.stopRequested && cfg_.stopRequested->load(std::memory_order_acquire))) {
    fillDriverSilence(doubleBufferIndex);
    if (supportsOutputReady_ && iasio_) iasio_->outputReady();
    return;
  }

  if (cfg_.paused && cfg_.paused->load(std::memory_order_acquire)) {
    cfg_.ring->serviceFlushWhenIdle();
    fillDriverSilence(doubleBufferIndex);
    if (cfg_.clockFlowing) cfg_.clockFlowing->store(false, std::memory_order_release);
    if (supportsOutputReady_ && iasio_) iasio_->outputReady();
    return;
  }

  if (cfg_.ring->isFlushPending()) {
    fillDriverSilence(doubleBufferIndex);
    if (cfg_.clockFlowing) cfg_.clockFlowing->store(false, std::memory_order_release);
    if (supportsOutputReady_ && iasio_) iasio_->outputReady();
    return;
  }

  for (uint32_t c = 0; c < outChannels_; ++c) {
    activeChannelPtrs_[c] = bufferInfos_[c].buffers[doubleBufferIndex];
  }

  const uint32_t srcFrameBytes = cfg_.srcChannels * SourceSampleBytes(cfg_.srcFmt);
  const double gain = cfg_.gain ? cfg_.gain->load(std::memory_order_relaxed) : 1.0;

  if (!resampled_) {
    const size_t wantedBytes = static_cast<size_t>(bufferFrames_) * srcFrameBytes;
    if (ringScratch_.size() < wantedBytes) ringScratch_.resize(wantedBytes);
    size_t gotBytes = cfg_.ring->read(ringScratch_.data(), wantedBytes);
    uint32_t gotFrames = static_cast<uint32_t>(gotBytes / srcFrameBytes);

    if (gotFrames == 0 && cfg_.ring->isDrainedAndEof()) {
      fillDriverSilence(doubleBufferIndex);
      if (cfg_.clockFlowing) cfg_.clockFlowing->store(false, std::memory_order_release);
      if (cfg_.ended) cfg_.ended->store(true, std::memory_order_release);
      if (supportsOutputReady_ && iasio_) iasio_->outputReady();
      return;
    }

    if (gotFrames > 0) {
      ConvertInterleavedToAsioChannels(
          ringScratch_.data(),
          activeChannelPtrs_.data(),
          gotFrames,
          cfg_.srcChannels,
          cfg_.srcFmt,
          outChannels_,
          channelFormats_.data(),
          gain);
    }
    if (gotFrames < static_cast<uint32_t>(bufferFrames_)) {
      for (uint32_t c = 0; c < outChannels_; ++c) {
        auto* dst = static_cast<uint8_t*>(activeChannelPtrs_[c]);
        if (!dst) continue;
        size_t stride = WireContainerBytes(channelFormats_[c]);
        std::memset(
            dst + static_cast<size_t>(gotFrames) * stride,
            0,
            static_cast<size_t>(bufferFrames_ - static_cast<long>(gotFrames)) * stride);
      }
    }

    if (gotFrames > 0) {
      uint64_t submitted = cfg_.framesRendered ? (cfg_.framesRendered->fetch_add(gotFrames, std::memory_order_relaxed) + gotFrames) : gotFrames;
      uint64_t latency = static_cast<uint64_t>(std::max<long>(0, outLatencyFrames_));
      uint64_t audible = submitted > latency ? (submitted - latency) : 0;
      if (cfg_.framesAudible) {
        uint64_t prev = cfg_.framesAudible->load(std::memory_order_acquire);
        cfg_.framesAudible->store(std::max(prev, audible), std::memory_order_release);
      }
      if (cfg_.clockSampleQpc) {
        LARGE_INTEGER nowQpc{};
        QueryPerformanceCounter(&nowQpc);
        cfg_.clockSampleQpc->store(nowQpc.QuadPart, std::memory_order_relaxed);
      }
      if (cfg_.clockFlowing) cfg_.clockFlowing->store(true, std::memory_order_release);
    } else if (cfg_.clockFlowing) {
      cfg_.clockFlowing->store(false, std::memory_order_release);
    }
  } else {
    // Hardware-clock-locked resampled path
    const uint32_t neededSrcFrames = std::max<uint32_t>(
        1,
        static_cast<uint32_t>(std::ceil((static_cast<double>(bufferFrames_) * cfg_.srcRate) / outRate_)) + 4);
    const size_t wantedBytes = static_cast<size_t>(neededSrcFrames) * srcFrameBytes;
    if (ringScratch_.size() < wantedBytes) ringScratch_.resize(wantedBytes);

    // Pull enough source frames to emit bufferFrames_ output frames
    std::vector<uint8_t> accumF32;
    accumF32.reserve(static_cast<size_t>(bufferFrames_) * cfg_.srcChannels * sizeof(float));
    const size_t dstF32FrameBytes = static_cast<size_t>(cfg_.srcChannels) * sizeof(float);
    const size_t targetF32Bytes = static_cast<size_t>(bufferFrames_) * dstF32FrameBytes;

    uint64_t consumedSrcFrames = 0;
    for (int iter = 0; iter < 4 && accumF32.size() < targetF32Bytes; ++iter) {
      size_t remainOut = (targetF32Bytes - accumF32.size()) / dstF32FrameBytes;
      uint32_t reqSrc = std::max<uint32_t>(
          1,
          static_cast<uint32_t>(std::ceil((static_cast<double>(remainOut) * cfg_.srcRate) / outRate_)) + 2);
      size_t reqBytes = std::min(wantedBytes, static_cast<size_t>(reqSrc) * srcFrameBytes);
      size_t got = cfg_.ring->read(ringScratch_.data(), reqBytes);
      uint32_t gotFrames = static_cast<uint32_t>(got / srcFrameBytes);
      if (gotFrames == 0) break;
      consumedSrcFrames += gotFrames;
      resampler_.process(ringScratch_.data(), gotFrames, cfg_.srcFmt, resampledScratch_);
      if (!resampledScratch_.empty()) {
        size_t take = std::min(resampledScratch_.size(), targetF32Bytes - accumF32.size());
        accumF32.insert(accumF32.end(), resampledScratch_.begin(), resampledScratch_.begin() + static_cast<std::ptrdiff_t>(take));
      }
    }

    uint32_t outFramesGot = static_cast<uint32_t>(accumF32.size() / dstF32FrameBytes);
    if (outFramesGot == 0 && cfg_.ring->isDrainedAndEof()) {
      fillDriverSilence(doubleBufferIndex);
      if (cfg_.clockFlowing) cfg_.clockFlowing->store(false, std::memory_order_release);
      if (cfg_.ended) cfg_.ended->store(true, std::memory_order_release);
      if (supportsOutputReady_ && iasio_) iasio_->outputReady();
      return;
    }

    if (outFramesGot > 0) {
      ConvertInterleavedToAsioChannels(
          accumF32.data(),
          activeChannelPtrs_.data(),
          outFramesGot,
          cfg_.srcChannels,
          SourceSampleFormat::F32,
          outChannels_,
          channelFormats_.data(),
          gain);
    }
    if (outFramesGot < static_cast<uint32_t>(bufferFrames_)) {
      for (uint32_t c = 0; c < outChannels_; ++c) {
        auto* dst = static_cast<uint8_t*>(activeChannelPtrs_[c]);
        if (!dst) continue;
        size_t stride = WireContainerBytes(channelFormats_[c]);
        std::memset(
            dst + static_cast<size_t>(outFramesGot) * stride,
            0,
            static_cast<size_t>(bufferFrames_ - static_cast<long>(outFramesGot)) * stride);
      }
    }

    if (consumedSrcFrames > 0) {
      uint64_t submitted = cfg_.framesRendered ? (cfg_.framesRendered->fetch_add(consumedSrcFrames, std::memory_order_relaxed) + consumedSrcFrames) : consumedSrcFrames;
      uint64_t latencySrc = static_cast<uint64_t>((static_cast<double>(std::max<long>(0, outLatencyFrames_)) * cfg_.srcRate) / outRate_);
      uint64_t audible = submitted > latencySrc ? (submitted - latencySrc) : 0;
      if (cfg_.framesAudible) {
        uint64_t prev = cfg_.framesAudible->load(std::memory_order_acquire);
        cfg_.framesAudible->store(std::max(prev, audible), std::memory_order_release);
      }
      if (cfg_.clockSampleQpc) {
        LARGE_INTEGER nowQpc{};
        QueryPerformanceCounter(&nowQpc);
        cfg_.clockSampleQpc->store(nowQpc.QuadPart, std::memory_order_relaxed);
      }
      if (cfg_.clockFlowing) cfg_.clockFlowing->store(true, std::memory_order_release);
    } else if (cfg_.clockFlowing) {
      cfg_.clockFlowing->store(false, std::memory_order_release);
    }
  }

  if (supportsOutputReady_ && iasio_) {
    iasio_->outputReady();
  }
}

inline bool AsioOutputBackend::openAndStart(const OpenConfig& cfg, OpenResult& resOut) {
  close(false);
  cfg_ = cfg;
  resetRequested_.store(false, std::memory_order_relaxed);
  staQuit_.store(false, std::memory_order_relaxed);
  started_.store(false, std::memory_order_relaxed);
  buffersCreated_.store(false, std::memory_order_relaxed);
  QueryPerformanceFrequency(&qpcFreq_);

  // Acquire free trampoline slot
  auto& table = AsioSlotTable();
  slotIndex_ = -1;
  for (size_t i = 0; i < kMaxAsioSlots; ++i) {
    bool expected = false;
    if (table[i].occupied.compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
      slotIndex_ = static_cast<int>(i);
      table[i].stopping.store(false, std::memory_order_release);
      table[i].inSwitch.store(false, std::memory_order_release);
      table[i].owner.store(this, std::memory_order_release);
      break;
    }
  }
  if (slotIndex_ < 0) {
    resOut.ok = false;
    resOut.error = "All ASIO callback slots are busy or leaked by unresponsive drivers";
    return false;
  }

  staWakeEvent_ = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  std::mutex initMu;
  std::condition_variable initCv;
  bool initDone = false;
  auto self = shared_from_this();

  staThread_ = std::thread([self, this, &initMu, &initCv, &initDone, &resOut]() {
    HRESULT comHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    comInitialized_ = (comHr == S_OK || comHr == S_FALSE);

    auto releaseSlot = [&]() {
      if (slotIndex_ >= 0) {
        auto& slot = AsioSlotTable()[static_cast<size_t>(slotIndex_)];
        slot.owner.store(nullptr, std::memory_order_release);
        slot.stopping.store(false, std::memory_order_release);
        slot.inSwitch.store(false, std::memory_order_release);
        slot.occupied.store(false, std::memory_order_release);
        slotIndex_ = -1;
      }
    };

    auto failInit = [&](const std::string& msg) {
      releaseSlot();
      resOut.ok = false;
      resOut.error = msg;
      {
        std::lock_guard<std::mutex> lk(initMu);
        initDone = true;
      }
      initCv.notify_one();
    };

    staHwnd_ = CreateWindowExW(0, L"STATIC", L"BitChordASIOHost", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), nullptr);

    IASIO* raw = nullptr;
    HRESULT hr = CoCreateInstance(cfg_.driver.clsid, nullptr, CLSCTX_INPROC_SERVER, cfg_.driver.clsid, reinterpret_cast<void**>(&raw));
    if (FAILED(hr) || !raw) {
      char buf[64]{};
      std::snprintf(buf, sizeof(buf), "Could not instantiate ASIO driver (0x%08lX)", static_cast<unsigned long>(hr));
      failInit(buf);
      if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
      if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
      return;
    }
    iasio_ = raw;

    if (iasio_->init(staHwnd_ ? static_cast<void*>(staHwnd_) : static_cast<void*>(GetDesktopWindow())) != ASIOTrue) {
      std::string err = AsioFriendlyError(ASE_NotPresent, iasio_, "ASIO driver initialization failed");
      iasio_->Release();
      iasio_ = nullptr;
      failInit(err);
      if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
      if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
      return;
    }

    long inCh = 0, outCh = 0;
    ASIOError err = iasio_->getChannels(&inCh, &outCh);
    if (!IsAsioOk(err) || outCh <= 0) {
      std::string msg = AsioFriendlyError(err, iasio_, "ASIO driver has no output channels");
      iasio_->Release();
      iasio_ = nullptr;
      failInit(msg);
      if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
      if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
      return;
    }

    uint32_t targetCh = cfg_.srcChannels;
    if (outCh < static_cast<long>(targetCh)) {
      if (outCh == 1 && targetCh > 1) {
        targetCh = 1;
        channelRemixed_ = true;
      } else {
        targetCh = static_cast<uint32_t>(outCh);
      }
    }
    outChannels_ = targetCh;

    // Sample rate negotiation with direct setSampleRate fallback and clock-lock check
    double reqRate = static_cast<double>(cfg_.srcRate);
    ASIOError canHr = iasio_->canSampleRate(reqRate);
    ASIOError setHr = iasio_->setSampleRate(reqRate);
    if (!IsAsioOk(setHr) && !IsAsioOk(canHr)) {
      // Try again after brief settle on picky USB/ASIO drivers
      std::this_thread::sleep_for(std::chrono::milliseconds(30));
      setHr = iasio_->setSampleRate(reqRate);
    }

    double actualRate = 0.0;
    if (!IsAsioOk(iasio_->getSampleRate(&actualRate)) || actualRate <= 0.0) {
      actualRate = IsAsioOk(setHr) ? reqRate : 0.0;
    }
    if (actualRate <= 0.0) {
      std::string msg = AsioFriendlyError(setHr, iasio_, "ASIO sample rate unsupported");
      iasio_->Release();
      iasio_ = nullptr;
      failInit(msg);
      if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
      if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
      return;
    }

    outRate_ = static_cast<uint32_t>(std::llround(actualRate));
    resampled_ = (outRate_ != cfg_.srcRate);
    if (resampled_) {
      resampler_.reset(cfg_.srcRate, outRate_, cfg_.srcChannels);
    }

    // Channel info & sample types
    channelFormats_.resize(outChannels_);
    for (uint32_t c = 0; c < outChannels_; ++c) {
      ASIOChannelInfo ci{};
      ci.channel = static_cast<long>(c);
      ci.isInput = ASIOFalse;
      ASIOError ciErr = iasio_->getChannelInfo(&ci);
      WireSampleFormat wf = WireSampleFormat::I32;
      if (!IsAsioOk(ciErr) || !AsioSampleTypeToWireFormat(ci.type, wf)) {
        std::string msg = "ASIO channel sample type is unsupported";
        iasio_->Release();
        iasio_ = nullptr;
        failInit(msg);
        if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
        if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
        return;
      }
      channelFormats_[c] = wf;
    }

    // Buffer sizes with fallback candidates
    long minSz = 0, maxSz = 0, prefSz = 0, gran = 0;
    ASIOError bsErr = iasio_->getBufferSize(&minSz, &maxSz, &prefSz, &gran);
    std::vector<long> candidates = IsAsioOk(bsErr)
        ? PickAsioBufferSizeCandidates(minSz, maxSz, prefSz, gran)
        : std::vector<long>{256, 512, 128};

    ASIOCallbacks cbs{};
    PopulateSlotCallbacks(slotIndex_, cbs);

    bool created = false;
    ASIOError cbErr = ASE_InvalidParameter;
    for (long candSz : candidates) {
      bufferInfos_.assign(outChannels_, ASIOBufferInfo{});
      for (uint32_t c = 0; c < outChannels_; ++c) {
        bufferInfos_[c].isInput = ASIOFalse;
        bufferInfos_[c].channelNum = static_cast<long>(c);
        bufferInfos_[c].buffers[0] = nullptr;
        bufferInfos_[c].buffers[1] = nullptr;
      }
      cbErr = iasio_->createBuffers(bufferInfos_.data(), static_cast<long>(outChannels_), candSz, &cbs);
      if (IsAsioOk(cbErr)) {
        bufferFrames_ = candSz;
        created = true;
        buffersCreated_.store(true, std::memory_order_release);
        break;
      }
    }

    if (!created) {
      std::string msg = AsioFriendlyError(cbErr, iasio_, "ASIO createBuffers failed");
      iasio_->Release();
      iasio_ = nullptr;
      failInit(msg);
      if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
      if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
      return;
    }

    long inLat = 0, outLat = 0;
    if (IsAsioOk(iasio_->getLatencies(&inLat, &outLat)) && outLat > 0) {
      outLatencyFrames_ = outLat;
    } else {
      outLatencyFrames_ = bufferFrames_ * 2;
    }
    supportsOutputReady_ = IsAsioOk(iasio_->outputReady());
    activeChannelPtrs_.resize(outChannels_, nullptr);

    // Prefill hardware buffers with silence before ASIOStart() (defer live pull rule)
    fillDriverSilence(0);
    fillDriverSilence(1);

    started_.store(true, std::memory_order_release);
    ASIOError stErr = iasio_->start();
    if (!IsAsioOk(stErr)) {
      started_.store(false, std::memory_order_release);
      std::string msg = AsioFriendlyError(stErr, iasio_, "ASIO start failed");
      iasio_->disposeBuffers();
      buffersCreated_.store(false, std::memory_order_release);
      iasio_->Release();
      iasio_ = nullptr;
      failInit(msg);
      if (staHwnd_) { DestroyWindow(staHwnd_); staHwnd_ = nullptr; }
      if (comInitialized_) { CoUninitialize(); comInitialized_ = false; }
      return;
    }

    WireSampleFormat primaryFmt = channelFormats_[0];
    resOut.ok = true;
    resOut.outputSampleRateHz = outRate_;
    resOut.outputChannels = outChannels_;
    resOut.outputBitDepth = WirePrecisionBits(primaryFmt);
    resOut.outputContainerBits = WireContainerBits(primaryFmt);
    resOut.wireFormatName = WireFormatName(primaryFmt);
    resOut.bufferFrames = static_cast<uint32_t>(bufferFrames_);
    resOut.latencyMs = outRate_ > 0 ? (static_cast<double>(outLatencyFrames_) * 1000.0) / static_cast<double>(outRate_) : 0.0;
    resOut.resampled = resampled_;
    resOut.channelRemixed = channelRemixed_;

    {
      std::lock_guard<std::mutex> lk(initMu);
      initDone = true;
    }
    initCv.notify_one();

    // STA message pump: drives ASIO driver internal windows, timers, and control panels
    while (!staQuit_.load(std::memory_order_acquire)) {
      MSG msg{};
      while (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
      if (controlPanelPending_.exchange(false, std::memory_order_acq_rel) &&
          panelState().load(std::memory_order_acquire) == 1 && iasio_) {
        controlPanelInModal_.store(true, std::memory_order_release);
        iasio_->controlPanel();
        controlPanelInModal_.store(false, std::memory_order_release);
        int cur = 1;
        panelState().compare_exchange_strong(cur, 0, std::memory_order_acq_rel);
      }
      if (staQuit_.load(std::memory_order_acquire)) break;
      HANDLE waitHandles[1] = {staWakeEvent_};
      DWORD cnt = staWakeEvent_ ? 1 : 0;
      MsgWaitForMultipleObjectsEx(cnt, cnt ? waitHandles : nullptr, 50, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
    }

    // Teardown on STA thread
    started_.store(false, std::memory_order_release);
    if (slotIndex_ >= 0) {
      AsioSlotTable()[static_cast<size_t>(slotIndex_)].stopping.store(true, std::memory_order_release);
    }

    if (iasio_) {
      iasio_->stop();
      if (buffersCreated_.load(std::memory_order_acquire)) {
        iasio_->disposeBuffers();
        buffersCreated_.store(false, std::memory_order_release);
      }
    }

    // Wait up to 500 ms for any active bufferSwitch callback to drain
    bool drained = true;
    if (slotIndex_ >= 0) {
      auto& slot = AsioSlotTable()[static_cast<size_t>(slotIndex_)];
      for (int i = 0; i < 100; ++i) {
        if (slot.activeCallbacks.load(std::memory_order_acquire) == 0) break;
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
      }
      if (slot.activeCallbacks.load(std::memory_order_acquire) > 0) {
        drained = false;
      }
    }

    if (drained) {
      if (iasio_) {
        iasio_->Release();
        iasio_ = nullptr;
      }
      bufferInfos_.clear();
      releaseSlot();
    } else {
      // Buggy vendor driver hung inside bufferSwitch: intentionally leak slot, IASIO*, and bufferInfos_.
      if (slotIndex_ >= 0) {
        AsioSlotTable()[static_cast<size_t>(slotIndex_)].owner.store(nullptr, std::memory_order_release);
        slotIndex_ = -1;
      }
      iasio_ = nullptr;
      (void)new std::vector<ASIOBufferInfo>(std::move(bufferInfos_));
    }

    if (staHwnd_) {
      DestroyWindow(staHwnd_);
      staHwnd_ = nullptr;
    }
    if (comInitialized_) {
      CoUninitialize();
      comInitialized_ = false;
    }
  });

  {
    std::unique_lock<std::mutex> lk(initMu);
    initCv.wait(lk, [&] { return initDone; });
  }
  if (!resOut.ok) {
    close(false);
    return false;
  }
  return true;
}

inline void AsioOutputBackend::close(bool processExiting) {
  staQuit_.store(true, std::memory_order_release);
  started_.store(false, std::memory_order_release);
  if (slotIndex_ >= 0) {
    AsioSlotTable()[static_cast<size_t>(slotIndex_)].stopping.store(true, std::memory_order_release);
  }
  if (staWakeEvent_) SetEvent(staWakeEvent_);
  if (staThread_.joinable()) {
    if (processExiting || controlPanelInModal_.load(std::memory_order_acquire)) {
      // Never join a blocked vendor modal ASIOControlPanel() or terminated process thread.
      staThread_.detach();
      return;
    }
    staThread_.join();
  }
  if (staWakeEvent_) {
    CloseHandle(staWakeEvent_);
    staWakeEvent_ = nullptr;
  }
}

inline bool AsioOutputBackend::openControlPanel(
    const AsioDriverRecord& driver,
    AsioOutputBackend* activeSession,
    std::string& errOut) {
  int expected = 0;  // IDLE
  if (!panelState().compare_exchange_strong(expected, 1, std::memory_order_acq_rel)) {
    errOut = expected == 1 ? "ASIO Control Panel is already open" : "Audio engine is shutting down";
    return false;
  }

  if (activeSession && activeSession->isActive() &&
      _stricmp(activeSession->activeDriverId().c_str(), driver.id.c_str()) == 0) {
    activeSession->triggerActiveControlPanel();
    return true;
  }

  // Run modal controlPanel() on a dedicated STA thread so it never blocks Electron or teardown.
  std::thread([driver]() {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    bool didCom = (hr == S_OK || hr == S_FALSE);
    HWND hwnd = CreateWindowExW(0, L"STATIC", L"BitChordASIOPanel", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, GetModuleHandleW(nullptr), nullptr);
    IASIO* panelAsio = nullptr;
    if (panelState().load(std::memory_order_acquire) == 1) {
      if (SUCCEEDED(CoCreateInstance(driver.clsid, nullptr, CLSCTX_INPROC_SERVER, driver.clsid, reinterpret_cast<void**>(&panelAsio))) && panelAsio) {
        if (panelAsio->init(hwnd ? static_cast<void*>(hwnd) : static_cast<void*>(GetDesktopWindow())) == ASIOTrue) {
          if (panelState().load(std::memory_order_acquire) == 1) {
            panelAsio->controlPanel();
          }
        }
        if (panelState().load(std::memory_order_acquire) != 2) {
          panelAsio->Release();
        }
      }
    }
    if (hwnd) DestroyWindow(hwnd);
    if (didCom) CoUninitialize();
    int cur = 1;
    panelState().compare_exchange_strong(cur, 0, std::memory_order_acq_rel);
  }).detach();

  return true;
}

}  // namespace bitchord::audio
