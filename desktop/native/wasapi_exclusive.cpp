#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <initguid.h>
#include <windows.h>
#include <delayimp.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <avrt.h>
#include <functiondiscoverykeys_devpkey.h>
#include <propvarutil.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <shlwapi.h>
#include <ksmedia.h>
#include <node_api.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "asio_backend.hpp"
#include "pcm_format.hpp"
#include "ring_buffer.hpp"

// Redirect delay-loaded node.exe imports to whichever host EXE loaded this addon
// (electron.exe in Electron, node.exe in Node/Vitest).
static FARPROC WINAPI DelayLoadExeHook(unsigned int event, DelayLoadInfo* info) {
  if (event == dliNotePreLoadLibrary && info && info->szDll && _stricmp(info->szDll, "node.exe") == 0) {
    return reinterpret_cast<FARPROC>(GetModuleHandleW(nullptr));
  }
  return nullptr;
}
extern "C" const PfnDliHook __pfnDliNotifyHook2 = DelayLoadExeHook;

// Process-exit guard: Windows kills worker threads before DllMain(DLL_PROCESS_DETACH)
// during ExitProcess(), so attempting std::thread::join() there causes std::terminate().
static std::atomic<bool> g_processExiting{false};

BOOL WINAPI DllMain(HINSTANCE, DWORD reason, LPVOID lpvReserved) {
  if (reason == DLL_PROCESS_DETACH && lpvReserved != nullptr) {
    g_processExiting.store(true, std::memory_order_release);
    bitchord::audio::AsioOutputBackend::beginShutdownPanels();
  }
  return TRUE;
}

namespace {

using bitchord::audio::AsioDiscoveryCache;
using bitchord::audio::AsioDriverRecord;
using bitchord::audio::AsioOutputBackend;
using bitchord::audio::ContainerProbeResult;
using bitchord::audio::ConvertInterleavedFrames;
using bitchord::audio::LockFreePcmRingBuffer;
using bitchord::audio::ProbeAudioContainerBytes;
using bitchord::audio::SourceSampleBytes;
using bitchord::audio::SourceSampleFormat;
using bitchord::audio::WireContainerBits;
using bitchord::audio::WireContainerBytes;
using bitchord::audio::WireFormatIsFloat;
using bitchord::audio::WireFormatName;
using bitchord::audio::WirePrecisionBits;
using bitchord::audio::WireSampleFormat;
using bitchord::audio::WireValidBits;

template <typename T>
class ComPtr {
 public:
  ComPtr() = default;
  ~ComPtr() { reset(); }
  ComPtr(const ComPtr&) = delete;
  ComPtr& operator=(const ComPtr&) = delete;
  ComPtr(ComPtr&& other) noexcept : ptr_(other.ptr_) { other.ptr_ = nullptr; }
  ComPtr& operator=(ComPtr&& other) noexcept {
    if (this != &other) {
      reset();
      ptr_ = other.ptr_;
      other.ptr_ = nullptr;
    }
    return *this;
  }

  T** put() {
    reset();
    return &ptr_;
  }
  void reset(T* next = nullptr) {
    if (ptr_) ptr_->Release();
    ptr_ = next;
  }
  T* get() const { return ptr_; }
  T* operator->() const { return ptr_; }
  explicit operator bool() const { return ptr_ != nullptr; }

 private:
  T* ptr_ = nullptr;
};

struct ComScope {
  HRESULT hr;
  ComScope() : hr(CoInitializeEx(nullptr, COINIT_MULTITHREADED)) {}
  ~ComScope() {
    if (hr == S_OK || hr == S_FALSE) CoUninitialize();
  }
};

static std::string WideToUtf8(const wchar_t* wide) {
  if (!wide || !*wide) return {};
  int bytes = WideCharToMultiByte(CP_UTF8, 0, wide, -1, nullptr, 0, nullptr, nullptr);
  if (bytes <= 1) return {};
  std::string out(static_cast<size_t>(bytes - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, wide, -1, out.data(), bytes, nullptr, nullptr);
  return out;
}

static std::wstring Utf8ToWide(const std::string& utf8) {
  if (utf8.empty()) return {};
  int chars = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
  if (chars <= 0) return {};
  std::wstring out(static_cast<size_t>(chars), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), out.data(), chars);
  return out;
}

static std::string TrimAscii(const std::string& s) {
  size_t b = 0;
  while (b < s.size() && std::isspace(static_cast<unsigned char>(s[b]))) ++b;
  size_t e = s.size();
  while (e > b && std::isspace(static_cast<unsigned char>(s[e - 1]))) --e;
  return s.substr(b, e - b);
}

static bool AsciiEqualsIgnoreCase(const std::string& a, const std::string& b) {
  return a.size() == b.size() && _stricmp(a.c_str(), b.c_str()) == 0;
}

static std::string FormatHResult(HRESULT hr) {
  char buf[32];
  std::snprintf(buf, sizeof(buf), "0x%08lX", static_cast<unsigned long>(hr));
  return std::string(buf);
}

static std::string FriendlyError(HRESULT hr, const char* context) {
  if (hr == AUDCLNT_E_DEVICE_IN_USE) return "Audio device is busy in exclusive mode with another application";
  if (hr == AUDCLNT_E_UNSUPPORTED_FORMAT) return "Audio device rejected the track's native sample rate / bit depth in exclusive mode";
  if (hr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED) return "Exclusive mode is disabled for this audio device in Windows Sound settings";
  if (hr == AUDCLNT_E_DEVICE_INVALIDATED) return "Audio device was disconnected";
  return std::string(context) + " (" + FormatHResult(hr) + ")";
}

struct OutputDeviceInfo {
  std::string id;
  std::string name;
  std::string backend;  // "wasapi" or "asio"
  std::string kind;
  std::string enumerator;
  bool isDefault = false;
  bool isExternal = false;
  bool isBluetooth = false;
  bool supportsControlPanel = false;
  uint32_t defaultSampleRateHz = 0;
  uint32_t defaultChannels = 0;
  uint32_t defaultBitDepth = 0;
};

static const char* FormFactorName(UINT32 formFactor) {
  switch (formFactor) {
    case RemoteNetworkDevice: return "network";
    case Speakers: return "speakers";
    case LineLevel: return "line";
    case Headphones: return "headphones";
    case Microphone: return "microphone";
    case Headset: return "headset";
    case Handset: return "handset";
    case UnknownDigitalPassthrough: return "digital";
    case SPDIF: return "spdif";
    case DigitalAudioDisplayDevice: return "hdmi";
    default: return "unknown";
  }
}

static bool ContainsCaseInsensitive(const std::string& haystack, const char* needle) {
  std::string lowerH = haystack;
  std::string lowerN = needle;
  std::transform(lowerH.begin(), lowerH.end(), lowerH.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
  std::transform(lowerN.begin(), lowerN.end(), lowerN.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
  return lowerH.find(lowerN) != std::string::npos;
}

static bool StartsWithCaseInsensitive(const std::string& haystack, const char* prefix) {
  const size_t n = std::strlen(prefix);
  if (haystack.size() < n) return false;
  for (size_t i = 0; i < n; ++i) {
    if (std::tolower(static_cast<unsigned char>(haystack[i])) != std::tolower(static_cast<unsigned char>(prefix[i]))) {
      return false;
    }
  }
  return true;
}

static bool IsBluetoothDevice(const std::string& name, const std::string& enumerator) {
  return StartsWithCaseInsensitive(enumerator, "BTH") ||
         ContainsCaseInsensitive(enumerator, "Bluetooth") ||
         ContainsCaseInsensitive(name, "Bluetooth") ||
         ContainsCaseInsensitive(name, "Hands-Free AG");
}

static bool ClassifyExternal(const std::string& name, const std::string& enumerator, UINT32 formFactor) {
  if (IsBluetoothDevice(name, enumerator)) return false;
  if (ContainsCaseInsensitive(enumerator, "USB")) return true;
  if (formFactor == SPDIF || formFactor == UnknownDigitalPassthrough || formFactor == DigitalAudioDisplayDevice || formFactor == LineLevel) return true;
  if (ContainsCaseInsensitive(name, "dac") ||
      ContainsCaseInsensitive(name, "usb") ||
      ContainsCaseInsensitive(name, "external") ||
      ContainsCaseInsensitive(name, "spdif") ||
      ContainsCaseInsensitive(name, "optical") ||
      ContainsCaseInsensitive(name, "coaxial") ||
      ContainsCaseInsensitive(name, "hdmi") ||
      ContainsCaseInsensitive(name, "displayport")) {
    return true;
  }
  if (formFactor == Headphones && !ContainsCaseInsensitive(enumerator, "HDAUDIO")) return true;
  return false;
}

static std::vector<OutputDeviceInfo>& WasapiDeviceCache() {
  static auto* cache = new std::vector<OutputDeviceInfo>();
  return *cache;
}

static bool& WasapiCachePopulated() {
  static bool pop = false;
  return pop;
}

static std::mutex& DeviceCacheMu() {
  static auto* mu = new std::mutex();
  return *mu;
}

static std::vector<OutputDeviceInfo> EnumerateOutputDevices(bool forceRefresh, bool hardwareBusy) {
  std::vector<OutputDeviceInfo> out;

  // 1. WASAPI Endpoints (skip live COM enumeration while an active stream owns hardware unless explicitly refreshed)
  {
    std::lock_guard<std::mutex> lk(DeviceCacheMu());
    if (hardwareBusy && !forceRefresh && WasapiCachePopulated()) {
      out = WasapiDeviceCache();
    }
  }

  if (out.empty() || forceRefresh || !hardwareBusy) {
    ComScope com;
    std::vector<OutputDeviceInfo> wasapiOut;
    ComPtr<IMMDeviceEnumerator> enumerator;
    if (SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(enumerator.put())))) {
      std::string defaultId;
      ComPtr<IMMDevice> defDev;
      if (SUCCEEDED(enumerator->GetDefaultAudioEndpoint(eRender, eConsole, defDev.put()))) {
        LPWSTR wid = nullptr;
        if (SUCCEEDED(defDev->GetId(&wid)) && wid) {
          defaultId = WideToUtf8(wid);
          CoTaskMemFree(wid);
        }
      }

      ComPtr<IMMDeviceCollection> collection;
      if (SUCCEEDED(enumerator->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, collection.put())) && collection) {
        UINT count = 0;
        if (SUCCEEDED(collection->GetCount(&count))) {
          for (UINT i = 0; i < count; ++i) {
            ComPtr<IMMDevice> dev;
            if (FAILED(collection->Item(i, dev.put())) || !dev) continue;

            OutputDeviceInfo info;
            info.backend = "wasapi";
            LPWSTR wid = nullptr;
            if (SUCCEEDED(dev->GetId(&wid)) && wid) {
              info.id = WideToUtf8(wid);
              CoTaskMemFree(wid);
            }
            if (info.id.empty()) continue;
            info.isDefault = AsciiEqualsIgnoreCase(info.id, defaultId);

            UINT32 formFactor = UnknownFormFactor;
            ComPtr<IPropertyStore> props;
            if (SUCCEEDED(dev->OpenPropertyStore(STGM_READ, props.put())) && props) {
              PROPVARIANT var;
              PropVariantInit(&var);
              if (SUCCEEDED(props->GetValue(PKEY_Device_FriendlyName, &var)) && var.vt == VT_LPWSTR && var.pwszVal) {
                info.name = WideToUtf8(var.pwszVal);
              }
              PropVariantClear(&var);

              PropVariantInit(&var);
              if (SUCCEEDED(props->GetValue(PKEY_AudioEndpoint_FormFactor, &var)) && (var.vt == VT_UI4 || var.vt == VT_I4)) {
                formFactor = var.ulVal;
              }
              PropVariantClear(&var);

              PropVariantInit(&var);
              if (SUCCEEDED(props->GetValue(PKEY_Device_EnumeratorName, &var)) && var.vt == VT_LPWSTR && var.pwszVal) {
                info.enumerator = WideToUtf8(var.pwszVal);
              }
              PropVariantClear(&var);
            }

            if (info.name.empty()) info.name = info.id;
            info.kind = FormFactorName(formFactor);
            info.isBluetooth = IsBluetoothDevice(info.name, info.enumerator);
            info.isExternal = !info.isBluetooth && ClassifyExternal(info.name, info.enumerator, formFactor);

            ComPtr<IAudioClient> client;
            if (SUCCEEDED(dev->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(client.put()))) && client) {
              WAVEFORMATEX* mix = nullptr;
              if (SUCCEEDED(client->GetMixFormat(&mix)) && mix) {
                info.defaultSampleRateHz = mix->nSamplesPerSec;
                info.defaultChannels = mix->nChannels;
                if (mix->wFormatTag == WAVE_FORMAT_EXTENSIBLE && mix->cbSize >= 22) {
                  auto* ext = reinterpret_cast<const WAVEFORMATEXTENSIBLE*>(mix);
                  info.defaultBitDepth = ext->Samples.wValidBitsPerSample ? ext->Samples.wValidBitsPerSample : mix->wBitsPerSample;
                } else {
                  info.defaultBitDepth = mix->wBitsPerSample;
                }
                CoTaskMemFree(mix);
              }
            }

            wasapiOut.push_back(std::move(info));
          }
        }
      }
    }

    if (!wasapiOut.empty() || !WasapiCachePopulated()) {
      std::lock_guard<std::mutex> lk(DeviceCacheMu());
      WasapiDeviceCache() = wasapiOut;
      WasapiCachePopulated() = true;
    }
    out = std::move(wasapiOut);
  }

  // 2. Steinberg ASIO drivers from cached HKLM\SOFTWARE\ASIO
  auto asioDrivers = AsioDiscoveryCache::list(forceRefresh, hardwareBusy);
  for (const auto& drv : asioDrivers) {
    OutputDeviceInfo info;
    info.id = drv.id;
    info.name = drv.name;
    info.backend = "asio";
    info.kind = "asio";
    info.enumerator = "ASIO";
    info.isDefault = false;
    info.isExternal = true;
    info.isBluetooth = false;
    info.supportsControlPanel = true;
    out.push_back(std::move(info));
  }

  return out;
}

static DWORD ChannelMaskFor(uint32_t channels) {
  switch (channels) {
    case 1: return SPEAKER_FRONT_CENTER;
    case 2: return KSAUDIO_SPEAKER_STEREO;
    case 4: return KSAUDIO_SPEAKER_QUAD;
    case 6: return KSAUDIO_SPEAKER_5POINT1_SURROUND;
    case 8: return KSAUDIO_SPEAKER_7POINT1_SURROUND;
    default: return (1u << std::min<uint32_t>(channels, 18)) - 1u;
  }
}

struct WasapiWireCandidate {
  WireSampleFormat format;
  bool extensible;
};

static std::vector<WasapiWireCandidate> CandidateWasapiWireFormats(uint32_t srcBits, bool srcFloat) {
  if (srcFloat) {
    return {
      {WireSampleFormat::F32, true},
      {WireSampleFormat::I24In32, true},
      {WireSampleFormat::I24, true},
      {WireSampleFormat::I32, true},
      {WireSampleFormat::I16, true},
      {WireSampleFormat::I16, false},
    };
  }
  if (srcBits <= 16) {
    return {
      {WireSampleFormat::I16, true},
      {WireSampleFormat::I16, false},
      {WireSampleFormat::I24In32, true},
      {WireSampleFormat::I24, true},
      {WireSampleFormat::I24, false},
      {WireSampleFormat::I32, true},
      {WireSampleFormat::F32, true},
    };
  }
  if (srcBits <= 24) {
    return {
      {WireSampleFormat::I24In32, true},
      {WireSampleFormat::I24, true},
      {WireSampleFormat::I24, false},
      {WireSampleFormat::I32, true},
      {WireSampleFormat::F32, true},
      {WireSampleFormat::I16, true},
      {WireSampleFormat::I16, false},
    };
  }
  return {
    {WireSampleFormat::I32, true},
    {WireSampleFormat::I24In32, true},
    {WireSampleFormat::I24, true},
    {WireSampleFormat::F32, true},
    {WireSampleFormat::I16, true},
    {WireSampleFormat::I16, false},
  };
}

static WAVEFORMATEXTENSIBLE MakeWasapiExtensible(uint32_t rate, uint32_t channels, WireSampleFormat fmt) {
  uint16_t containerBits = WireContainerBits(fmt);
  uint16_t validBits = WireValidBits(fmt);
  WAVEFORMATEXTENSIBLE wfx{};
  wfx.Format.wFormatTag = WAVE_FORMAT_EXTENSIBLE;
  wfx.Format.nChannels = static_cast<WORD>(channels);
  wfx.Format.nSamplesPerSec = rate;
  wfx.Format.wBitsPerSample = containerBits;
  wfx.Format.nBlockAlign = static_cast<WORD>(channels * (containerBits / 8));
  wfx.Format.nAvgBytesPerSec = rate * wfx.Format.nBlockAlign;
  wfx.Format.cbSize = sizeof(WAVEFORMATEXTENSIBLE) - sizeof(WAVEFORMATEX);
  wfx.Samples.wValidBitsPerSample = validBits;
  wfx.dwChannelMask = ChannelMaskFor(channels);
  wfx.SubFormat = WireFormatIsFloat(fmt) ? KSDATAFORMAT_SUBTYPE_IEEE_FLOAT : KSDATAFORMAT_SUBTYPE_PCM;
  return wfx;
}

static std::vector<REFERENCE_TIME> BuildWasapiPeriodLadder(REFERENCE_TIME defPeriod, REFERENCE_TIME minPeriod) {
  const REFERENCE_TIME floorPeriod = std::max<REFERENCE_TIME>(minPeriod, 50000);  // >= 5 ms
  std::vector<REFERENCE_TIME> raw = {
    std::max<REFERENCE_TIME>(minPeriod, 400000),  // 40 ms
    std::max<REFERENCE_TIME>(minPeriod, 200000),  // 20 ms
    std::max<REFERENCE_TIME>(minPeriod, defPeriod > 0 ? defPeriod : 200000),
    floorPeriod,
  };
  std::vector<REFERENCE_TIME> ladder;
  for (REFERENCE_TIME p : raw) {
    if (p > 0 && std::find(ladder.begin(), ladder.end(), p) == ladder.end()) {
      ladder.push_back(p);
    }
  }
  return ladder;
}

struct ExclusiveStateSnapshot {
  bool active = false;
  bool paused = false;
  bool ended = false;
  bool deviceLost = false;
  bool clockFlowing = false;
  std::string backend = "none";
  std::string deviceId;
  std::string deviceName;
  std::string driverName;
  double currentTimeSec = 0.0;
  double durationSec = 0.0;
  uint32_t sourceSampleRateHz = 0;
  uint32_t sourceBitDepth = 0;
  uint32_t sourceChannels = 0;
  std::string sourceCodec;
  bool sourceLossless = false;
  uint32_t outputSampleRateHz = 0;
  uint32_t outputBitDepth = 0;
  uint32_t outputContainerBits = 0;
  uint32_t outputChannels = 0;
  std::string wireFormat;
  bool resampled = false;
  bool channelRemixed = false;
  uint32_t bufferFrames = 0;
  double latencyMs = 0.0;
  double ringLatencyMs = 0.0;
  uint32_t trackGeneration = 0;
  std::string error;
};

static bool MemoryHasFlacSeektable(const std::vector<uint8_t>& buf) {
  if (buf.size() < 8 || std::memcmp(buf.data(), "fLaC", 4) != 0) return false;
  size_t pos = 4;
  while (pos + 4 <= buf.size()) {
    uint8_t hdr = buf[pos];
    uint32_t len = (static_cast<uint32_t>(buf[pos + 1]) << 16) |
                   (static_cast<uint32_t>(buf[pos + 2]) << 8) |
                   static_cast<uint32_t>(buf[pos + 3]);
    pos += 4;
    if (pos + len > buf.size()) break;
    if ((hdr & 0x7Fu) == 3 && len >= 18) return true;
    pos += len;
    if (hdr & 0x80u) break;
  }
  return false;
}

static bool FileHasFlacSeektable(const std::wstring& path) {
  HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                         nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  uint8_t magic[4]{};
  DWORD read = 0;
  bool ok = false;
  if (ReadFile(h, magic, 4, &read, nullptr) && read == 4 && std::memcmp(magic, "fLaC", 4) == 0) {
    uint8_t hdr[4]{};
    while (ReadFile(h, hdr, 4, &read, nullptr) && read == 4) {
      uint32_t len = (static_cast<uint32_t>(hdr[1]) << 16) |
                     (static_cast<uint32_t>(hdr[2]) << 8) |
                     static_cast<uint32_t>(hdr[3]);
      if ((hdr[0] & 0x7Fu) == 3 && len >= 18) {
        ok = true;
        break;
      }
      if (hdr[0] & 0x80u) break;
      LARGE_INTEGER move{};
      move.QuadPart = static_cast<LONGLONG>(len);
      if (!SetFilePointerEx(h, move, nullptr, FILE_CURRENT)) break;
    }
  }
  CloseHandle(h);
  return ok;
}

static std::vector<uint8_t> ReadLocalFilePrefix(const std::wstring& path, size_t maxBytes = 262144) {
  HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                         nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (h == INVALID_HANDLE_VALUE) return {};
  LARGE_INTEGER fileSize{};
  GetFileSizeEx(h, &fileSize);
  size_t toRead = fileSize.QuadPart > 0 ? static_cast<size_t>(std::min<LONGLONG>(fileSize.QuadPart, maxBytes)) : maxBytes;
  std::vector<uint8_t> buf(toRead);
  DWORD got = 0;
  if (!ReadFile(h, buf.data(), static_cast<DWORD>(toRead), &got, nullptr)) got = 0;
  CloseHandle(h);
  buf.resize(got);
  return buf;
}

static const char* CodecNameForMfGuid(const GUID& subType, bool& isLosslessOut) {
  if (IsEqualGUID(subType, MFAudioFormat_FLAC)) { isLosslessOut = true; return "FLAC"; }
  if (IsEqualGUID(subType, MFAudioFormat_ALAC)) { isLosslessOut = true; return "ALAC"; }
  if (IsEqualGUID(subType, MFAudioFormat_PCM)) { isLosslessOut = true; return "PCM"; }
  if (IsEqualGUID(subType, MFAudioFormat_Float)) { isLosslessOut = true; return "PCM-Float"; }
  if (IsEqualGUID(subType, MFAudioFormat_AAC)) { isLosslessOut = false; return "AAC"; }
  if (IsEqualGUID(subType, MFAudioFormat_MP3)) { isLosslessOut = false; return "MP3"; }
  if (IsEqualGUID(subType, MFAudioFormat_Dolby_DDPlus) || IsEqualGUID(subType, MFAudioFormat_Dolby_AC3)) {
    isLosslessOut = false;
    return "E-AC-3";
  }
  if (IsEqualGUID(subType, MFAudioFormat_Opus)) { isLosslessOut = false; return "Opus"; }
  if (IsEqualGUID(subType, MFAudioFormat_Vorbis)) { isLosslessOut = false; return "Vorbis"; }
  isLosslessOut = false;
  return "";
}

class ExclusiveSession {
 public:
  ~ExclusiveSession() { stop(g_processExiting.load(std::memory_order_acquire)); }

  bool isHardwareBusy() const {
    return hardwareOwned_.load(std::memory_order_acquire);
  }

  AsioOutputBackend* activeAsioBackend() const {
    return asioBackend_.get();
  }

  bool start(
      const std::string& filePath,
      std::vector<uint8_t> memoryBytes,
      const std::string& requestedDeviceId,
      const std::string& requestedBackend,
      double startSec,
      bool startPaused,
      double volume,
      uint32_t trackGeneration,
      std::string& errorOut) {
    stop(false);

    filePath_ = filePath;
    memoryBytes_ = std::move(memoryBytes);
    requestedDeviceId_ = TrimAscii(requestedDeviceId);
    requestedBackend_ = TrimAscii(requestedBackend);
    paused_.store(startPaused, std::memory_order_relaxed);
    ended_.store(false, std::memory_order_relaxed);
    deviceLost_.store(false, std::memory_order_relaxed);
    stopRequested_.store(false, std::memory_order_relaxed);
    hardwareOwned_.store(false, std::memory_order_relaxed);
    framesRendered_.store(0, std::memory_order_relaxed);
    framesAudible_.store(0, std::memory_order_relaxed);
    clockFlowing_.store(false, std::memory_order_relaxed);
    clockSampleQpc_.store(0, std::memory_order_relaxed);
    gain_.store(std::clamp(volume, 0.0, 1.0), std::memory_order_relaxed);
    trackGeneration_ = trackGeneration;
    waitEpoch_.fetch_add(1, std::memory_order_acq_rel);

    firstSampleAligned_ = false;
    readerPrimed_ = false;
    isFlacStream_ = false;
    hasFlacSeektable_ = false;
    seqDecodedFrames_ = 0;
    seqSkipTargetFrames_.store(-1, std::memory_order_relaxed);
    skipUntilTs100ns_.store(-1, std::memory_order_relaxed);
    needHwAnchor_.store(true, std::memory_order_relaxed);
    useAsio_ = false;
    channelRemixed_ = false;
    resampled_ = false;
    QueryPerformanceFrequency(&qpcFreq_);

    {
      std::lock_guard<std::mutex> lk(metaMu_);
      meta_ = ExclusiveStateSnapshot{};
      meta_.trackGeneration = trackGeneration;
    }

    std::mutex initMu;
    std::condition_variable initCv;
    bool initDone = false;
    bool initOk = false;

    engineThread_ = std::thread([this, startSec, &initMu, &initCv, &initDone, &initOk, &errorOut]() {
      ComScope com;
      HRESULT mfHr = MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET);
      bool mfStarted = SUCCEEDED(mfHr);

      auto finishInit = [&](bool ok, const std::string& err) {
        std::lock_guard<std::mutex> lk(initMu);
        initOk = ok;
        if (!ok) errorOut = err;
        initDone = true;
        initCv.notify_one();
      };

      if (!mfStarted) {
        finishInit(false, FriendlyError(mfHr, "Media Foundation initialization failed"));
        return;
      }

      std::string err;
      if (!openDecoderAndBackend(startSec, err)) {
        cleanupResources(false);
        MFShutdown();
        finishInit(false, err);
        return;
      }

      hardwareOwned_.store(true, std::memory_order_release);
      finishInit(true, {});
      runLoop();
      hardwareOwned_.store(false, std::memory_order_release);
      cleanupResources(g_processExiting.load(std::memory_order_acquire));
      MFShutdown();
    });

    std::unique_lock<std::mutex> lk(initMu);
    initCv.wait(lk, [&] { return initDone; });
    if (!initOk) {
      stop(false);
      return false;
    }
    return true;
  }

  void pause() { paused_.store(true, std::memory_order_release); }

  void resume() { paused_.store(false, std::memory_order_release); }

  void setVolume(double v) {
    gain_.store(std::clamp(v, 0.0, 1.0), std::memory_order_release);
  }

  void seek(double sec) {
    if (sec < 0) sec = 0;
    {
      std::lock_guard<std::mutex> lk(seekMu_);
      seekTargetSec_ = sec;
      ring_.requestFlush();
    }
    ended_.store(false, std::memory_order_relaxed);
  }

  void stop(bool processExiting) {
    waitEpoch_.fetch_add(1, std::memory_order_acq_rel);
    stopRequested_.store(true, std::memory_order_release);
    ring_.markStreamLost();
    if (wakeEvent_) SetEvent(wakeEvent_);
    if (engineThread_.joinable()) {
      if (processExiting) {
        engineThread_.detach();
      } else {
        engineThread_.join();
      }
    }
    hardwareOwned_.store(false, std::memory_order_release);
    {
      std::lock_guard<std::mutex> lk(metaMu_);
      meta_.active = false;
    }
  }

  ExclusiveStateSnapshot state() {
    std::lock_guard<std::mutex> lk(metaMu_);
    ExclusiveStateSnapshot snap = meta_;
    snap.paused = paused_.load(std::memory_order_acquire);
    snap.ended = ended_.load(std::memory_order_acquire);
    snap.deviceLost = deviceLost_.load(std::memory_order_acquire);
    if (snap.deviceLost && snap.error.empty()) {
      snap.error = "Audio device disconnected";
    }
    snap.clockFlowing = clockFlowing_.load(std::memory_order_acquire) && !snap.paused && !snap.ended && !snap.deviceLost;
    if (snap.sourceSampleRateHz > 0) {
      double sec = static_cast<double>(framesAudible_.load(std::memory_order_acquire)) / static_cast<double>(snap.sourceSampleRateHz);
      if (snap.clockFlowing && qpcFreq_.QuadPart > 0) {
        LARGE_INTEGER nowQpc{};
        QueryPerformanceCounter(&nowQpc);
        double dt = static_cast<double>(nowQpc.QuadPart - clockSampleQpc_.load(std::memory_order_relaxed)) /
                    static_cast<double>(qpcFreq_.QuadPart);
        if (dt > 0.0 && dt < 0.25) sec += dt;
      }
      if (snap.durationSec > 0 && sec > snap.durationSec) sec = snap.durationSec;
      snap.currentTimeSec = sec;
    }
    return snap;
  }

 private:
  bool openDecoderAndBackend(double startSec, std::string& errOut) {
    // Determine whether ASIO or WASAPI Exclusive is requested
    bool wantAsio = AsciiEqualsIgnoreCase(requestedBackend_, "asio") ||
                    StartsWithCaseInsensitive(requestedDeviceId_, "asio:");
    AsioDriverRecord asioDriver{};
    if (wantAsio) {
      if (!requestedDeviceId_.empty()) {
        if (!AsioDiscoveryCache::findById(requestedDeviceId_, asioDriver, false) &&
            !AsioDiscoveryCache::findById(requestedDeviceId_, asioDriver, true)) {
          errOut = "Selected ASIO driver is not installed or unavailable";
          return false;
        }
      } else {
        auto drivers = AsioDiscoveryCache::list(false, false);
        if (drivers.empty()) drivers = AsioDiscoveryCache::list(true, false);
        if (drivers.empty()) {
          errOut = "No ASIO audio drivers found on this PC";
          return false;
        }
        asioDriver = drivers.front();
      }
    }

    // Open Media Foundation source
    HRESULT hr = S_OK;
    ContainerProbeResult probe{};
    bool isHttpPath = filePath_.rfind("http://", 0) == 0 || filePath_.rfind("https://", 0) == 0;
    if (!memoryBytes_.empty()) {
      probe = ProbeAudioContainerBytes(memoryBytes_.data(), std::min<size_t>(memoryBytes_.size(), 262144));
      memStream_.reset(SHCreateMemStream(memoryBytes_.data(), static_cast<UINT>(memoryBytes_.size())));
      if (!memStream_) {
        errOut = "Failed to allocate stream for native audio decode";
        return false;
      }
      hr = MFCreateMFByteStreamOnStream(memStream_.get(), mfByteStream_.put());
      if (FAILED(hr)) {
        errOut = FriendlyError(hr, "Failed to wrap audio buffer for Media Foundation");
        return false;
      }
      hr = MFCreateSourceReaderFromByteStream(mfByteStream_.get(), nullptr, reader_.put());
    } else {
      std::wstring wPath = Utf8ToWide(filePath_);
      if (!isHttpPath && !wPath.empty()) {
        auto prefix = ReadLocalFilePrefix(wPath);
        if (!prefix.empty()) probe = ProbeAudioContainerBytes(prefix.data(), prefix.size());
      }
      hr = MFCreateSourceReaderFromURL(wPath.c_str(), nullptr, reader_.put());
    }
    if (FAILED(hr) || !reader_) {
      errOut = FriendlyError(hr, "Failed to open audio stream natively");
      return false;
    }

    reader_->SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS, FALSE);
    reader_->SetStreamSelection(MF_SOURCE_READER_FIRST_AUDIO_STREAM, TRUE);

    ComPtr<IMFMediaType> nativeType;
    hr = reader_->GetNativeMediaType(MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, nativeType.put());
    if (FAILED(hr) || !nativeType) {
      errOut = FriendlyError(hr, "No audio stream found");
      return false;
    }

    UINT32 mfRate = 0, mfChannels = 0, mfBits = 0;
    GUID srcSubType = GUID_NULL;
    nativeType->GetGUID(MF_MT_SUBTYPE, &srcSubType);
    nativeType->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &mfRate);
    nativeType->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &mfChannels);
    nativeType->GetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, &mfBits);

    bool mfLossless = false;
    const char* mfCodec = CodecNameForMfGuid(srcSubType, mfLossless);

    uint32_t srcRate = probe.valid && probe.sampleRateHz > 0 ? probe.sampleRateHz : mfRate;
    uint32_t srcChannels = probe.valid && probe.channels > 0 ? probe.channels : mfChannels;
    uint32_t srcBits = 0;
    bool srcLossless = false;
    std::string srcCodec = mfCodec;

    if (probe.valid) {
      srcLossless = probe.lossless;
      if (!probe.codec.empty()) srcCodec = probe.codec;
      if (probe.lossless && probe.bitDepth > 0) srcBits = probe.bitDepth;
    } else if (mfLossless) {
      srcLossless = true;
      srcBits = mfBits;
    }

    isFlacStream_ = IsEqualGUID(srcSubType, MFAudioFormat_FLAC) || srcCodec == "FLAC";
    if (isFlacStream_) {
      if (!memoryBytes_.empty()) {
        hasFlacSeektable_ = MemoryHasFlacSeektable(memoryBytes_);
      } else if (!filePath_.empty() && !isHttpPath) {
        hasFlacSeektable_ = FileHasFlacSeektable(Utf8ToWide(filePath_));
      } else {
        hasFlacSeektable_ = false;
      }
    }

    if (srcRate == 0 || srcChannels == 0) {
      errOut = "Unsupported audio stream sample rate or channel count";
      return false;
    }

    // Request exact integer PCM from Media Foundation (no float intermediate on integer sources!)
    bool wantFloatDecode = (probe.valid && probe.isFloat) || IsEqualGUID(srcSubType, MFAudioFormat_Float);
    std::vector<std::pair<GUID, uint32_t>> mfTryOrder;
    if (wantFloatDecode) {
      mfTryOrder = {
        {MFAudioFormat_Float, 32},
        {MFAudioFormat_PCM, 32},
        {MFAudioFormat_PCM, 24},
        {MFAudioFormat_PCM, 16},
      };
    } else if (srcBits >= 32) {
      mfTryOrder = {
        {MFAudioFormat_PCM, 32},
        {MFAudioFormat_PCM, 24},
        {MFAudioFormat_PCM, 16},
        {MFAudioFormat_Float, 32},
      };
    } else if (srcBits == 24 || srcBits == 20) {
      mfTryOrder = {
        {MFAudioFormat_PCM, 24},
        {MFAudioFormat_PCM, 32},
        {MFAudioFormat_PCM, 16},
        {MFAudioFormat_Float, 32},
      };
    } else {
      mfTryOrder = {
        {MFAudioFormat_PCM, 16},
        {MFAudioFormat_PCM, 24},
        {MFAudioFormat_PCM, 32},
        {MFAudioFormat_Float, 32},
      };
    }

    bool typeSet = false;
    for (const auto& req : mfTryOrder) {
      ComPtr<IMFMediaType> pcmReq;
      if (FAILED(MFCreateMediaType(pcmReq.put()))) continue;
      pcmReq->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
      pcmReq->SetGUID(MF_MT_SUBTYPE, req.first);
      pcmReq->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, mfRate > 0 ? mfRate : srcRate);
      pcmReq->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, mfChannels > 0 ? mfChannels : srcChannels);
      pcmReq->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, req.second);
      if (SUCCEEDED(reader_->SetCurrentMediaType(MF_SOURCE_READER_FIRST_AUDIO_STREAM, nullptr, pcmReq.get()))) {
        typeSet = true;
        break;
      }
    }
    if (!typeSet) {
      errOut = "Media Foundation could not configure PCM output at the source sample rate";
      return false;
    }

    ComPtr<IMFMediaType> curType;
    hr = reader_->GetCurrentMediaType(MF_SOURCE_READER_FIRST_AUDIO_STREAM, curType.put());
    if (FAILED(hr) || !curType) {
      errOut = FriendlyError(hr, "Failed reading negotiated PCM type");
      return false;
    }

    UINT32 pcmRate = 0, pcmChannels = 0, pcmBits = 0;
    GUID curSub = GUID_NULL;
    curType->GetGUID(MF_MT_SUBTYPE, &curSub);
    curType->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &pcmRate);
    curType->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &pcmChannels);
    curType->GetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, &pcmBits);

    if (pcmRate != srcRate) {
      errOut = "Native decoder changed sample rate; refusing hidden resampling";
      return false;
    }
    if (pcmChannels != srcChannels) {
      channelRemixed_ = true;
    }

    bool decodedFloat = IsEqualGUID(curSub, MFAudioFormat_Float);
    if (decodedFloat && !wantFloatDecode && srcBits > 24) {
      // Float32 intermediate cannot preserve >24-bit integer precision cleanly
      errOut = "Decoder forced float32 intermediate on >24-bit lossless source";
      return false;
    }

    SourceSampleFormat srcFmt = SourceSampleFormat::I16;
    if (decodedFloat) srcFmt = SourceSampleFormat::F32;
    else if (pcmBits >= 32) srcFmt = SourceSampleFormat::I32;
    else if (pcmBits == 24) srcFmt = SourceSampleFormat::I24;
    else srcFmt = SourceSampleFormat::I16;

    double durationSec = 0.0;
    PROPVARIANT durVar;
    PropVariantInit(&durVar);
    if (SUCCEEDED(reader_->GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE, MF_PD_DURATION, &durVar))) {
      if (durVar.vt == VT_UI8) durationSec = static_cast<double>(durVar.uhVal.QuadPart) / 10000000.0;
      else if (durVar.vt == VT_I8) durationSec = static_cast<double>(durVar.hVal.QuadPart) / 10000000.0;
    }
    PropVariantClear(&durVar);

    pcmRate_ = pcmRate;
    pcmChannels_ = pcmChannels;
    srcFmt_ = srcFmt;
    pcmFrameBytes_ = static_cast<size_t>(pcmChannels_) * SourceSampleBytes(srcFmt_);

    // Target ~125 ms lock-free SPSC ring buffer capacity
    const size_t ringTargetFrames = std::max<size_t>(pcmRate_ / 8, 4096);
    ring_.reset(pcmFrameBytes_, ringTargetFrames);
    double ringMs = (static_cast<double>(ringTargetFrames) * 1000.0) / static_cast<double>(pcmRate_);

    // Open ASIO or WASAPI Exclusive BEFORE pulling/consuming live source frames (defer live pull rule)
    if (wantAsio) {
      useAsio_ = true;
      asioBackend_ = std::make_shared<AsioOutputBackend>();
      AsioOutputBackend::OpenConfig acfg{};
      acfg.driver = asioDriver;
      acfg.srcRate = pcmRate_;
      acfg.srcChannels = pcmChannels_;
      acfg.srcFmt = srcFmt_;
      acfg.ring = &ring_;
      acfg.paused = &paused_;
      acfg.stopRequested = &stopRequested_;
      acfg.ended = &ended_;
      acfg.deviceLost = &deviceLost_;
      acfg.framesRendered = &framesRendered_;
      acfg.framesAudible = &framesAudible_;
      acfg.clockSampleQpc = &clockSampleQpc_;
      acfg.clockFlowing = &clockFlowing_;
      acfg.gain = &gain_;
      acfg.errorOut = &errOut;

      AsioOutputBackend::OpenResult ares{};
      if (!asioBackend_->openAndStart(acfg, ares)) {
        errOut = ares.error.empty() ? "ASIO initialization failed" : ares.error;
        asioBackend_.reset();
        return false;
      }

      if (startSec > 0.02) {
        seekReaderAndArmSkip(startSec, pcmRate_);
      }

      resampled_ = ares.resampled;
      channelRemixed_ = channelRemixed_ || ares.channelRemixed;

      std::lock_guard<std::mutex> lk(metaMu_);
      meta_.active = true;
      meta_.backend = "asio";
      meta_.deviceId = asioDriver.id;
      meta_.deviceName = asioDriver.name;
      meta_.driverName = asioDriver.keyName;
      meta_.durationSec = durationSec;
      meta_.sourceSampleRateHz = srcRate;
      meta_.sourceBitDepth = srcLossless ? srcBits : 0;
      meta_.sourceChannels = srcChannels;
      meta_.sourceCodec = srcCodec;
      meta_.sourceLossless = srcLossless;
      meta_.outputSampleRateHz = ares.outputSampleRateHz;
      meta_.outputBitDepth = ares.outputBitDepth;
      meta_.outputContainerBits = ares.outputContainerBits;
      meta_.outputChannels = ares.outputChannels;
      meta_.wireFormat = ares.wireFormatName;
      meta_.resampled = resampled_;
      meta_.channelRemixed = channelRemixed_;
      meta_.bufferFrames = ares.bufferFrames;
      meta_.latencyMs = ares.latencyMs;
      meta_.ringLatencyMs = ringMs;
      meta_.trackGeneration = trackGeneration_;
      return true;
    }

    // ---- WASAPI Exclusive path ----
    ComPtr<IMMDeviceEnumerator> enumerator;
    hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(enumerator.put()));
    if (FAILED(hr) || !enumerator) {
      errOut = FriendlyError(hr, "Failed to create audio device enumerator");
      return false;
    }

    if (!requestedDeviceId_.empty()) {
      std::wstring wId = Utf8ToWide(requestedDeviceId_);
      hr = enumerator->GetDevice(wId.c_str(), device_.put());
    } else {
      hr = enumerator->GetDefaultAudioEndpoint(eRender, eConsole, device_.put());
    }
    if (FAILED(hr) || !device_) {
      errOut = FriendlyError(hr, "Could not open selected output device");
      return false;
    }

    std::string devId;
    std::string devName;
    {
      LPWSTR wid = nullptr;
      if (SUCCEEDED(device_->GetId(&wid)) && wid) {
        devId = WideToUtf8(wid);
        CoTaskMemFree(wid);
      }
      ComPtr<IPropertyStore> props;
      if (SUCCEEDED(device_->OpenPropertyStore(STGM_READ, props.put())) && props) {
        PROPVARIANT var;
        PropVariantInit(&var);
        if (SUCCEEDED(props->GetValue(PKEY_Device_FriendlyName, &var)) && var.vt == VT_LPWSTR && var.pwszVal) {
          devName = WideToUtf8(var.pwszVal);
        }
        PropVariantClear(&var);
      }
    }

    // Format + channel negotiation with UAC2 settle/retry & strict COM re-activation
    WireSampleFormat chosenWireFmt = WireSampleFormat::I16;
    WAVEFORMATEXTENSIBLE chosenExt{};
    WAVEFORMATEX chosenSimple{};
    bool useSimple = false;
    uint32_t outChannels = pcmChannels_;
    UINT32 bufferFrames = 0;
    bool initialized = false;
    HRESULT lastHr = E_FAIL;

    std::vector<uint32_t> channelAttempts = {pcmChannels_};
    if (pcmChannels_ > 1) channelAttempts.push_back(1);

    const auto wireCandidates = CandidateWasapiWireFormats(pcmBits, decodedFloat);

    for (int settleAttempt = 0; settleAttempt < 3 && !initialized && !stopRequested_.load(std::memory_order_acquire); ++settleAttempt) {
      if (settleAttempt > 0) {
        // USB UAC2 rate switches / AUDCLNT_E_DEVICE_IN_USE settle window
        std::this_thread::sleep_for(std::chrono::milliseconds(35));
      }

      for (uint32_t tryCh : channelAttempts) {
        ComPtr<IAudioClient> probeClient;
        hr = device_->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(probeClient.put()));
        if (FAILED(hr) || !probeClient) {
          lastHr = hr;
          continue;
        }

        for (const auto& cand : wireCandidates) {
          WAVEFORMATEXTENSIBLE wfxExt{};
          WAVEFORMATEX wfxSimple{};
          const WAVEFORMATEX* fmtPtr = nullptr;

          if (cand.extensible) {
            wfxExt = MakeWasapiExtensible(pcmRate_, tryCh, cand.format);
            fmtPtr = &wfxExt.Format;
          } else {
            uint16_t bits = WireContainerBits(cand.format);
            wfxSimple.wFormatTag = WAVE_FORMAT_PCM;
            wfxSimple.nChannels = static_cast<WORD>(tryCh);
            wfxSimple.nSamplesPerSec = pcmRate_;
            wfxSimple.wBitsPerSample = bits;
            wfxSimple.nBlockAlign = static_cast<WORD>(tryCh * (bits / 8));
            wfxSimple.nAvgBytesPerSec = pcmRate_ * wfxSimple.nBlockAlign;
            wfxSimple.cbSize = 0;
            fmtPtr = &wfxSimple;
          }

          if (probeClient->IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, fmtPtr, nullptr) != S_OK) {
            continue;
          }

          REFERENCE_TIME defPeriod = 0, minPeriod = 0;
          probeClient->GetDevicePeriod(&defPeriod, &minPeriod);
          auto periodLadder = BuildWasapiPeriodLadder(defPeriod, minPeriod);

          for (REFERENCE_TIME tryDur : periodLadder) {
            audioClient_.reset();
            hr = device_->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(audioClient_.put()));
            if (FAILED(hr) || !audioClient_) {
              lastHr = hr;
              continue;
            }

            hr = audioClient_->Initialize(AUDCLNT_SHAREMODE_EXCLUSIVE, AUDCLNT_STREAMFLAGS_EVENTCALLBACK, tryDur, tryDur, fmtPtr, nullptr);
            if (hr == AUDCLNT_E_BUFFER_SIZE_NOT_ALIGNED) {
              UINT32 unalignedFrames = 0;
              HRESULT bsHr = audioClient_->GetBufferSize(&unalignedFrames);
              audioClient_.reset();  // Strict COM re-activation: release and re-activate fresh IAudioClient
              if (SUCCEEDED(bsHr) && unalignedFrames > 0) {
                REFERENCE_TIME alignedDur = static_cast<REFERENCE_TIME>(std::llround(10000000.0 * unalignedFrames / pcmRate_));
                hr = device_->Activate(__uuidof(IAudioClient), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(audioClient_.put()));
                if (SUCCEEDED(hr) && audioClient_) {
                  hr = audioClient_->Initialize(AUDCLNT_SHAREMODE_EXCLUSIVE, AUDCLNT_STREAMFLAGS_EVENTCALLBACK, alignedDur, alignedDur, fmtPtr, nullptr);
                }
              }
            }

            if (SUCCEEDED(hr)) {
              UINT32 gotBuf = 0;
              if (SUCCEEDED(audioClient_->GetBufferSize(&gotBuf)) && gotBuf > 0) {
                bufferFrames = gotBuf;
                chosenWireFmt = cand.format;
                chosenExt = wfxExt;
                chosenSimple = wfxSimple;
                useSimple = !cand.extensible;
                outChannels = tryCh;
                channelRemixed_ = (tryCh != srcChannels);
                initialized = true;
                break;
              }
            }

            lastHr = hr;
            audioClient_.reset();
            if (hr == AUDCLNT_E_DEVICE_IN_USE || hr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED) {
              break;
            }
          }
          if (initialized || lastHr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED) break;
        }
        if (initialized || lastHr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED) break;
      }
      if (lastHr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED) break;
    }

    if (!initialized || !audioClient_) {
      if (lastHr == AUDCLNT_E_DEVICE_IN_USE || lastHr == AUDCLNT_E_EXCLUSIVE_MODE_NOT_ALLOWED || lastHr == AUDCLNT_E_DEVICE_INVALIDATED) {
        errOut = FriendlyError(lastHr, "WASAPI Exclusive initialization failed");
      } else if (lastHr != E_FAIL) {
        errOut = FriendlyError(lastHr, "WASAPI Exclusive initialization failed");
      } else {
        errOut = "DAC rejected " + std::to_string(pcmRate_) + " Hz / " + std::to_string(pcmBits) + "-bit in WASAPI Exclusive mode";
      }
      return false;
    }

    wakeEvent_ = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    if (!wakeEvent_) {
      errOut = "Failed creating audio wait event";
      return false;
    }
    hr = audioClient_->SetEventHandle(wakeEvent_);
    if (FAILED(hr)) {
      errOut = FriendlyError(hr, "Failed binding exclusive audio event");
      return false;
    }

    hr = audioClient_->GetService(__uuidof(IAudioRenderClient), reinterpret_cast<void**>(renderClient_.put()));
    if (FAILED(hr) || !renderClient_) {
      errOut = FriendlyError(hr, "Failed acquiring audio render client");
      return false;
    }

    audioClock_.reset();
    clockFreq_ = 0;
    if (SUCCEEDED(audioClient_->GetService(__uuidof(IAudioClock), reinterpret_cast<void**>(audioClock_.put()))) && audioClock_) {
      if (FAILED(audioClock_->GetFrequency(&clockFreq_))) clockFreq_ = 0;
    }

    wireFmt_ = chosenWireFmt;
    outChannels_ = outChannels;
    wireBlockAlign_ = static_cast<uint32_t>(outChannels_) * WireContainerBytes(wireFmt_);
    bufferFrames_ = bufferFrames;

    // Prefill hardware buffer with silence and call Start() BEFORE pulling live source frames
    BYTE* initData = nullptr;
    if (SUCCEEDED(renderClient_->GetBuffer(bufferFrames_, &initData)) && initData) {
      std::memset(initData, 0, static_cast<size_t>(bufferFrames_) * wireBlockAlign_);
      renderClient_->ReleaseBuffer(bufferFrames_, AUDCLNT_BUFFERFLAGS_SILENT);
    }

    HRESULT startHr = audioClient_->Start();
    if (FAILED(startHr)) {
      errOut = FriendlyError(startHr, "Failed starting WASAPI Exclusive stream");
      return false;
    }

    if (startSec > 0.02) {
      seekReaderAndArmSkip(startSec, pcmRate_);
    }

    {
      std::lock_guard<std::mutex> lk(metaMu_);
      meta_.active = true;
      meta_.backend = "wasapi";
      meta_.deviceId = devId;
      meta_.deviceName = devName;
      meta_.driverName = devName;
      meta_.durationSec = durationSec;
      meta_.sourceSampleRateHz = srcRate;
      meta_.sourceBitDepth = srcLossless ? srcBits : 0;
      meta_.sourceChannels = srcChannels;
      meta_.sourceCodec = srcCodec;
      meta_.sourceLossless = srcLossless;
      meta_.outputSampleRateHz = pcmRate_;
      meta_.outputBitDepth = WirePrecisionBits(wireFmt_);
      meta_.outputContainerBits = WireContainerBits(wireFmt_);
      meta_.outputChannels = outChannels_;
      meta_.wireFormat = WireFormatName(wireFmt_);
      meta_.resampled = false;
      meta_.channelRemixed = channelRemixed_;
      meta_.bufferFrames = bufferFrames;
      meta_.latencyMs = (static_cast<double>(bufferFrames) * 1000.0) / static_cast<double>(pcmRate_);
      meta_.ringLatencyMs = ringMs;
      meta_.trackGeneration = trackGeneration_;
    }

    (void)chosenExt;
    (void)chosenSimple;
    (void)useSimple;
    return true;
  }

  void seekReaderAndArmSkip(double targetSec, uint32_t pcmRate) {
    if (!reader_) return;
    const double clampedSec = std::max(0.0, targetSec);
    const uint64_t targetFrames = static_cast<uint64_t>(std::llround(clampedSec * static_cast<double>(pcmRate)));

    if (isFlacStream_ && !hasFlacSeektable_) {
      if (readerPrimed_ || clampedSec <= 0.02) {
        PROPVARIANT zeroVar;
        PropVariantInit(&zeroVar);
        zeroVar.vt = VT_I8;
        zeroVar.hVal.QuadPart = 0;
        reader_->SetCurrentPosition(GUID_NULL, zeroVar);
        PropVariantClear(&zeroVar);
      }
      seqDecodedFrames_ = 0;
      skipUntilTs100ns_.store(-1, std::memory_order_release);
      seqSkipTargetFrames_.store(clampedSec > 0.02 ? static_cast<int64_t>(targetFrames) : -1, std::memory_order_release);
      framesRendered_.store(targetFrames, std::memory_order_relaxed);
      framesAudible_.store(targetFrames, std::memory_order_release);
      clockFlowing_.store(false, std::memory_order_release);
      needHwAnchor_.store(true, std::memory_order_release);
      firstSampleAligned_ = (clampedSec > 0.02);
      return;
    }

    if (!readerPrimed_ && clampedSec > 0.02) {
      for (int i = 0; i < 4; ++i) {
        DWORD primeFlags = 0;
        ComPtr<IMFSample> primeSample;
        HRESULT primeHr = reader_->ReadSample(
            MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, nullptr, &primeFlags, nullptr, primeSample.put());
        readerPrimed_ = true;
        if (FAILED(primeHr) || (primeFlags & MF_SOURCE_READERF_ENDOFSTREAM) || primeSample) break;
      }
    }
    const LONGLONG target100ns = static_cast<LONGLONG>(std::llround(clampedSec * 10000000.0));
    PROPVARIANT posVar;
    PropVariantInit(&posVar);
    posVar.vt = VT_I8;
    posVar.hVal.QuadPart = target100ns;
    reader_->SetCurrentPosition(GUID_NULL, posVar);
    PropVariantClear(&posVar);
    seqSkipTargetFrames_.store(-1, std::memory_order_release);
    skipUntilTs100ns_.store(clampedSec > 0.02 ? target100ns : -1, std::memory_order_release);
    framesRendered_.store(targetFrames, std::memory_order_relaxed);
    framesAudible_.store(targetFrames, std::memory_order_release);
    clockFlowing_.store(false, std::memory_order_release);
    needHwAnchor_.store(true, std::memory_order_release);
    firstSampleAligned_ = (clampedSec > 0.02);
  }

  void runDecoderLoop() {
    ComScope com;
    const uint64_t myWaitEpoch = waitEpoch_.load(std::memory_order_acquire);
    while (!stopRequested_.load(std::memory_order_acquire) &&
           !ring_.isStreamLost() &&
           waitEpoch_.load(std::memory_order_acquire) == myWaitEpoch) {
      if (ring_.isFlushPending()) {
        double target = 0.0;
        uint64_t req = 0;
        {
          std::lock_guard<std::mutex> lk(seekMu_);
          target = seekTargetSec_;
          req = ring_.pendingFlushEpoch();
        }
        seekReaderAndArmSkip(target, pcmRate_);
        ring_.acknowledgeFlushProducer(req);
      }

      if (ring_.isDrainedAndEof()) {
        std::this_thread::sleep_for(std::chrono::milliseconds(15));
        continue;
      }

      DWORD flags = 0;
      LONGLONG sampleTs = -1;
      ComPtr<IMFSample> sample;
      HRESULT hr = reader_->ReadSample(
          MF_SOURCE_READER_FIRST_AUDIO_STREAM, 0, nullptr, &flags, &sampleTs, sample.put());
      readerPrimed_ = true;
      if (FAILED(hr) || (flags & MF_SOURCE_READERF_ENDOFSTREAM)) {
        skipUntilTs100ns_.store(-1, std::memory_order_release);
        seqSkipTargetFrames_.store(-1, std::memory_order_release);
        ring_.markEof(true);
        std::this_thread::sleep_for(std::chrono::milliseconds(20));
        continue;
      }
      if (!sample) continue;

      ComPtr<IMFMediaBuffer> mbuf;
      if (FAILED(sample->ConvertToContiguousBuffer(mbuf.put())) || !mbuf) continue;
      BYTE* rawPtr = nullptr;
      DWORD rawLen = 0;
      if (SUCCEEDED(mbuf->Lock(&rawPtr, nullptr, &rawLen)) && rawPtr && rawLen > 0) {
        BYTE* writePtr = rawPtr;
        DWORD writeLen = rawLen;
        const int64_t seqTarget = seqSkipTargetFrames_.load(std::memory_order_acquire);
        const LONGLONG skipUntil = skipUntilTs100ns_.load(std::memory_order_acquire);
        if (seqTarget >= 0) {
          const size_t sampleFrames = pcmFrameBytes_ > 0 ? (static_cast<size_t>(rawLen) / pcmFrameBytes_) : 0;
          const uint64_t startFrame = seqDecodedFrames_;
          const uint64_t endFrame = startFrame + sampleFrames;
          seqDecodedFrames_ = endFrame;
          if (endFrame <= static_cast<uint64_t>(seqTarget)) {
            mbuf->Unlock();
            continue;
          }
          if (startFrame < static_cast<uint64_t>(seqTarget) && sampleFrames > 0) {
            const size_t trimFrames = static_cast<size_t>(static_cast<uint64_t>(seqTarget) - startFrame);
            const size_t trimBytes = trimFrames * pcmFrameBytes_;
            writePtr += trimBytes;
            writeLen -= static_cast<DWORD>(trimBytes);
          }
          const uint64_t alignedFrames = static_cast<uint64_t>(seqTarget);
          framesRendered_.store(alignedFrames, std::memory_order_relaxed);
          framesAudible_.store(alignedFrames, std::memory_order_release);
          needHwAnchor_.store(true, std::memory_order_release);
          seqSkipTargetFrames_.store(-1, std::memory_order_release);
          firstSampleAligned_ = true;
        } else if (skipUntil >= 0 && sampleTs >= 0) {
          const size_t sampleFrames = pcmFrameBytes_ > 0 ? (static_cast<size_t>(rawLen) / pcmFrameBytes_) : 0;
          const LONGLONG sampleDur100ns = pcmRate_ > 0
              ? static_cast<LONGLONG>(std::llround(static_cast<double>(sampleFrames) * 10000000.0 / pcmRate_))
              : 0;
          const LONGLONG sampleEnd100ns = sampleTs + sampleDur100ns;
          if (sampleEnd100ns <= skipUntil) {
            mbuf->Unlock();
            continue;
          }
          if (sampleTs < skipUntil && sampleFrames > 0) {
            const size_t trimFrames = std::min<size_t>(
                sampleFrames - 1,
                static_cast<size_t>((static_cast<double>(skipUntil - sampleTs) / 10000000.0) * pcmRate_));
            const size_t trimBytes = trimFrames * pcmFrameBytes_;
            writePtr += trimBytes;
            writeLen -= static_cast<DWORD>(trimBytes);
            const LONGLONG actualStart100ns = sampleTs
                + static_cast<LONGLONG>(std::llround(static_cast<double>(trimFrames) * 10000000.0 / pcmRate_));
            const uint64_t alignedFrames =
                static_cast<uint64_t>(std::llround((static_cast<double>(actualStart100ns) / 10000000.0) * pcmRate_));
            framesRendered_.store(alignedFrames, std::memory_order_relaxed);
            framesAudible_.store(alignedFrames, std::memory_order_release);
            needHwAnchor_.store(true, std::memory_order_release);
          } else {
            const uint64_t alignedFrames =
                static_cast<uint64_t>(std::llround((static_cast<double>(sampleTs) / 10000000.0) * pcmRate_));
            framesRendered_.store(alignedFrames, std::memory_order_relaxed);
            framesAudible_.store(alignedFrames, std::memory_order_release);
            needHwAnchor_.store(true, std::memory_order_release);
          }
          skipUntilTs100ns_.store(-1, std::memory_order_release);
          firstSampleAligned_ = true;
        } else if (!firstSampleAligned_ && sampleTs >= 0) {
          firstSampleAligned_ = true;
          if (sampleTs > 0 && sampleTs < 50000000) {
            const uint64_t alignedFrames =
                static_cast<uint64_t>(std::llround((static_cast<double>(sampleTs) / 10000000.0) * pcmRate_));
            framesRendered_.store(alignedFrames, std::memory_order_relaxed);
            framesAudible_.store(alignedFrames, std::memory_order_release);
            needHwAnchor_.store(true, std::memory_order_release);
          }
        }

        // Write into lock-free ring, yielding briefly when full and breaking immediately on seek/stop/loss.
        size_t written = 0;
        while (written < writeLen &&
               !stopRequested_.load(std::memory_order_acquire) &&
               !ring_.isStreamLost() &&
               !ring_.isFlushPending() &&
               waitEpoch_.load(std::memory_order_acquire) == myWaitEpoch) {
          size_t n = ring_.writeSome(writePtr + written, writeLen - written);
          if (n > 0) {
            written += n;
          } else {
            std::this_thread::sleep_for(std::chrono::milliseconds(2));
          }
        }
        mbuf->Unlock();
      }
    }
  }

  void runLoop() {
    decoderThread_ = std::thread([this]() { runDecoderLoop(); });

    if (useAsio_) {
      // ASIO callback thread pulls directly from lock-free ring; monitor stop/disconnect/reset here.
      while (!stopRequested_.load(std::memory_order_acquire)) {
        if (asioBackend_ && asioBackend_->isResetRequested()) {
          {
            std::lock_guard<std::mutex> lk(metaMu_);
            meta_.error = "ASIO driver requested reset or changed sample rate";
          }
          ring_.markStreamLost();
          deviceLost_.store(true, std::memory_order_release);
          break;
        }
        if (deviceLost_.load(std::memory_order_acquire)) {
          {
            std::lock_guard<std::mutex> lk(metaMu_);
            if (meta_.error.empty()) meta_.error = "ASIO device disconnected";
          }
          ring_.markStreamLost();
          break;
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(20));
      }
      stopRequested_.store(true, std::memory_order_release);
      ring_.markStreamLost();
      if (decoderThread_.joinable()) {
        if (g_processExiting.load(std::memory_order_acquire)) decoderThread_.detach();
        else decoderThread_.join();
      }
      return;
    }

    // WASAPI Exclusive real-time event loop (zero locks in RT path)
    DWORD taskIdx = 0;
    HANDLE mmTask = AvSetMmThreadCharacteristicsW(L"Pro Audio", &taskIdx);

    std::vector<uint8_t> pcmScratch(static_cast<size_t>(bufferFrames_) * pcmFrameBytes_);
    bool hwAnchorSet = false;
    UINT64 hwAnchorDevPos = 0;
    uint64_t hwAnchorTrackFrames = 0;
    int consecutiveTimeouts = 0;

    while (!stopRequested_.load(std::memory_order_acquire)) {
      DWORD waitRes = WaitForSingleObject(wakeEvent_, 200);
      if (stopRequested_.load(std::memory_order_acquire)) break;

      if (waitRes == WAIT_TIMEOUT) {
        ring_.serviceFlushWhenIdle();
        if (++consecutiveTimeouts >= 10) {
          {
            std::lock_guard<std::mutex> lk(metaMu_);
            meta_.error = "Audio device stalled (hardware clock stopped)";
          }
          ring_.markStreamLost();
          deviceLost_.store(true, std::memory_order_release);
          break;
        }
        continue;
      }
      if (waitRes != WAIT_OBJECT_0) {
        {
          std::lock_guard<std::mutex> lk(metaMu_);
          meta_.error = "Audio event wait failed";
        }
        ring_.markStreamLost();
        deviceLost_.store(true, std::memory_order_release);
        break;
      }
      consecutiveTimeouts = 0;

      // Full-period write without GetCurrentPadding() (required for USB DACs like JadeAudio JA11)
      BYTE* outData = nullptr;
      HRESULT hr = renderClient_->GetBuffer(bufferFrames_, &outData);
      if (hr == AUDCLNT_E_DEVICE_INVALIDATED) {
        {
          std::lock_guard<std::mutex> lk(metaMu_);
          meta_.error = "External audio device was disconnected";
        }
        ring_.markStreamLost();
        deviceLost_.store(true, std::memory_order_release);
        break;
      }
      if (FAILED(hr) || !outData) continue;

      if (paused_.load(std::memory_order_acquire) || ring_.isFlushPending()) {
        ring_.serviceFlushWhenIdle();
        std::memset(outData, 0, static_cast<size_t>(bufferFrames_) * wireBlockAlign_);
        renderClient_->ReleaseBuffer(bufferFrames_, AUDCLNT_BUFFERFLAGS_SILENT);
        clockFlowing_.store(false, std::memory_order_release);
        hwAnchorSet = false;
        continue;
      }

      const size_t wantedBytes = static_cast<size_t>(bufferFrames_) * pcmFrameBytes_;
      size_t gotBytes = ring_.read(pcmScratch.data(), wantedBytes);
      uint32_t gotFrames = static_cast<uint32_t>(gotBytes / pcmFrameBytes_);

      if (gotFrames == 0 && ring_.isDrainedAndEof()) {
        std::memset(outData, 0, static_cast<size_t>(bufferFrames_) * wireBlockAlign_);
        renderClient_->ReleaseBuffer(bufferFrames_, AUDCLNT_BUFFERFLAGS_SILENT);
        clockFlowing_.store(false, std::memory_order_release);
        ended_.store(true, std::memory_order_release);
        continue;
      }

      if (gotFrames > 0) {
        ConvertInterleavedFrames(
            pcmScratch.data(),
            outData,
            gotFrames,
            pcmChannels_,
            srcFmt_,
            outChannels_,
            wireFmt_,
            gain_.load(std::memory_order_relaxed));
      }
      if (gotFrames < bufferFrames_) {
        std::memset(
            outData + static_cast<size_t>(gotFrames) * wireBlockAlign_,
            0,
            static_cast<size_t>(bufferFrames_ - gotFrames) * wireBlockAlign_);
      }

      HRESULT relHr = renderClient_->ReleaseBuffer(bufferFrames_, gotFrames == 0 ? AUDCLNT_BUFFERFLAGS_SILENT : 0);
      if (relHr == AUDCLNT_E_DEVICE_INVALIDATED) {
        {
          std::lock_guard<std::mutex> lk(metaMu_);
          meta_.error = "External audio device was disconnected";
        }
        ring_.markStreamLost();
        deviceLost_.store(true, std::memory_order_release);
        break;
      }
      if (gotFrames > 0) {
        const uint64_t submitted = framesRendered_.fetch_add(gotFrames, std::memory_order_relaxed) + gotFrames;
        if (needHwAnchor_.exchange(false, std::memory_order_acquire)) {
          hwAnchorSet = false;
        }
        if (audioClock_ && clockFreq_ > 0 && pcmRate_ > 0) {
          UINT64 devPos = 0;
          if (SUCCEEDED(audioClock_->GetPosition(&devPos, nullptr))) {
            LARGE_INTEGER nowQpc{};
            QueryPerformanceCounter(&nowQpc);
            if (!hwAnchorSet) {
              hwAnchorSet = true;
              const UINT64 prerollDev =
                  static_cast<UINT64>((static_cast<double>(bufferFrames_) / static_cast<double>(pcmRate_)) * static_cast<double>(clockFreq_));
              hwAnchorDevPos = devPos + prerollDev;
              hwAnchorTrackFrames = framesAudible_.load(std::memory_order_acquire);
              clockFlowing_.store(false, std::memory_order_release);
            } else if (devPos >= hwAnchorDevPos) {
              const uint64_t playedDelta =
                  static_cast<uint64_t>((static_cast<double>(devPos - hwAnchorDevPos) * static_cast<double>(pcmRate_)) / static_cast<double>(clockFreq_));
              framesAudible_.store(std::min<uint64_t>(submitted, hwAnchorTrackFrames + playedDelta), std::memory_order_release);
              clockSampleQpc_.store(nowQpc.QuadPart, std::memory_order_relaxed);
              clockFlowing_.store(true, std::memory_order_release);
            }
          }
        } else {
          const uint64_t minBase = framesAudible_.load(std::memory_order_acquire);
          const uint64_t fallbackAudible = submitted > bufferFrames_ ? std::max(minBase, submitted - bufferFrames_) : minBase;
          framesAudible_.store(fallbackAudible, std::memory_order_release);
        }
      } else {
        clockFlowing_.store(false, std::memory_order_release);
      }
    }

    if (audioClient_) audioClient_->Stop();
    stopRequested_.store(true, std::memory_order_release);
    ring_.markStreamLost();
    if (decoderThread_.joinable()) {
      if (g_processExiting.load(std::memory_order_acquire)) decoderThread_.detach();
      else decoderThread_.join();
    }
    if (mmTask) AvRevertMmThreadCharacteristics(mmTask);
  }

  void cleanupResources(bool processExiting) {
    if (asioBackend_) {
      asioBackend_->close(processExiting);
      asioBackend_.reset();
    }
    audioClock_.reset();
    renderClient_.reset();
    audioClient_.reset();
    device_.reset();
    reader_.reset();
    mfByteStream_.reset();
    memStream_.reset();
    memoryBytes_.clear();
    if (wakeEvent_) {
      CloseHandle(wakeEvent_);
      wakeEvent_ = nullptr;
    }
  }

  std::string filePath_;
  std::vector<uint8_t> memoryBytes_;
  std::string requestedDeviceId_;
  std::string requestedBackend_;

  ComPtr<IMMDevice> device_;
  ComPtr<IAudioClient> audioClient_;
  ComPtr<IAudioRenderClient> renderClient_;
  ComPtr<IAudioClock> audioClock_;
  UINT64 clockFreq_ = 0;
  LARGE_INTEGER qpcFreq_{};
  ComPtr<IStream> memStream_;
  ComPtr<IMFByteStream> mfByteStream_;
  ComPtr<IMFSourceReader> reader_;
  HANDLE wakeEvent_ = nullptr;

  std::shared_ptr<AsioOutputBackend> asioBackend_;
  bool useAsio_ = false;

  uint32_t pcmRate_ = 0;
  uint32_t pcmChannels_ = 0;
  uint32_t outChannels_ = 0;
  SourceSampleFormat srcFmt_ = SourceSampleFormat::I16;
  WireSampleFormat wireFmt_ = WireSampleFormat::I16;
  size_t pcmFrameBytes_ = 4;
  uint32_t wireBlockAlign_ = 4;
  UINT32 bufferFrames_ = 0;
  bool channelRemixed_ = false;
  bool resampled_ = false;
  uint32_t trackGeneration_ = 0;

  LockFreePcmRingBuffer ring_;
  std::thread engineThread_;
  std::thread decoderThread_;

  std::atomic<bool> stopRequested_{false};
  std::atomic<bool> hardwareOwned_{false};
  std::atomic<bool> paused_{false};
  std::atomic<bool> ended_{false};
  std::atomic<bool> deviceLost_{false};
  std::atomic<uint64_t> framesRendered_{0};
  std::atomic<uint64_t> framesAudible_{0};
  std::atomic<LONGLONG> clockSampleQpc_{0};
  std::atomic<bool> clockFlowing_{false};
  std::atomic<bool> needHwAnchor_{true};
  std::atomic<double> gain_{1.0};
  std::atomic<uint64_t> waitEpoch_{0};

  bool firstSampleAligned_ = false;
  bool readerPrimed_ = false;
  bool isFlacStream_ = false;
  bool hasFlacSeektable_ = false;
  uint64_t seqDecodedFrames_ = 0;
  std::atomic<int64_t> seqSkipTargetFrames_{-1};
  std::atomic<LONGLONG> skipUntilTs100ns_{-1};

  std::mutex seekMu_;
  double seekTargetSec_ = 0.0;

  std::mutex metaMu_;
  ExclusiveStateSnapshot meta_;
};

struct AddonInstance {
  std::unique_ptr<ExclusiveSession> session = std::make_unique<ExclusiveSession>();
};

static AddonInstance* GetAddonInstance(napi_env env) {
  void* data = nullptr;
  if (napi_get_instance_data(env, &data) == napi_ok && data) {
    return static_cast<AddonInstance*>(data);
  }
  return nullptr;
}

static void CleanupHook(void* arg) {
  auto* inst = static_cast<AddonInstance*>(arg);
  if (!inst) return;
  AsioOutputBackend::beginShutdownPanels();
  if (inst->session) {
    inst->session->stop(g_processExiting.load(std::memory_order_acquire));
  }
  if (!g_processExiting.load(std::memory_order_acquire)) {
    delete inst;
  }
}

static napi_value MakeString(napi_env env, const std::string& s) {
  napi_value v = nullptr;
  napi_create_string_utf8(env, s.data(), s.size(), &v);
  return v;
}

static napi_value MakeBool(napi_env env, bool b) {
  napi_value v = nullptr;
  napi_get_boolean(env, b, &v);
  return v;
}

static napi_value MakeUint32(napi_env env, uint32_t n) {
  napi_value v = nullptr;
  napi_create_uint32(env, n, &v);
  return v;
}

static napi_value MakeDouble(napi_env env, double n) {
  napi_value v = nullptr;
  napi_create_double(env, n, &v);
  return v;
}

static std::string GetStringProp(napi_env env, napi_value obj, const char* key) {
  napi_value val = nullptr;
  if (napi_get_named_property(env, obj, key, &val) != napi_ok || !val) return {};
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_string) return {};
  size_t len = 0;
  napi_get_value_string_utf8(env, val, nullptr, 0, &len);
  std::string out(len, '\0');
  napi_get_value_string_utf8(env, val, out.data(), len + 1, &len);
  return out;
}

static double GetDoubleProp(napi_env env, napi_value obj, const char* key, double fallback) {
  napi_value val = nullptr;
  if (napi_get_named_property(env, obj, key, &val) != napi_ok || !val) return fallback;
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_number) return fallback;
  double out = fallback;
  napi_get_value_double(env, val, &out);
  return out;
}

static uint32_t GetUint32Prop(napi_env env, napi_value obj, const char* key, uint32_t fallback) {
  napi_value val = nullptr;
  if (napi_get_named_property(env, obj, key, &val) != napi_ok || !val) return fallback;
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_number) return fallback;
  uint32_t out = fallback;
  napi_get_value_uint32(env, val, &out);
  return out;
}

static bool GetBoolProp(napi_env env, napi_value obj, const char* key, bool fallback) {
  napi_value val = nullptr;
  if (napi_get_named_property(env, obj, key, &val) != napi_ok || !val) return fallback;
  napi_valuetype type = napi_undefined;
  if (napi_typeof(env, val, &type) != napi_ok || type != napi_boolean) return fallback;
  bool out = fallback;
  napi_get_value_bool(env, val, &out);
  return out;
}

static std::vector<uint8_t> ExtractBytesProp(napi_env env, napi_value obj) {
  std::vector<uint8_t> memBytes;
  napi_value bytesVal = nullptr;
  if (napi_get_named_property(env, obj, "bytes", &bytesVal) == napi_ok && bytesVal) {
    bool isBuf = false;
    bool isTyped = false;
    napi_is_buffer(env, bytesVal, &isBuf);
    napi_is_typedarray(env, bytesVal, &isTyped);
    if (isBuf) {
      void* data = nullptr;
      size_t len = 0;
      if (napi_get_buffer_info(env, bytesVal, &data, &len) == napi_ok && data && len > 0) {
        const auto* p = static_cast<const uint8_t*>(data);
        memBytes.assign(p, p + len);
      }
    } else if (isTyped) {
      napi_typedarray_type ttype;
      size_t len = 0;
      void* data = nullptr;
      if (napi_get_typedarray_info(env, bytesVal, &ttype, &len, &data, nullptr, nullptr) == napi_ok &&
          ttype == napi_uint8_array && data && len > 0) {
        const auto* p = static_cast<const uint8_t*>(data);
        memBytes.assign(p, p + len);
      }
    }
  }
  return memBytes;
}

static napi_value SnapshotToJs(napi_env env, const ExclusiveStateSnapshot& s) {
  napi_value obj = nullptr;
  napi_create_object(env, &obj);
  napi_set_named_property(env, obj, "active", MakeBool(env, s.active));
  napi_set_named_property(env, obj, "paused", MakeBool(env, s.paused));
  napi_set_named_property(env, obj, "ended", MakeBool(env, s.ended));
  napi_set_named_property(env, obj, "deviceLost", MakeBool(env, s.deviceLost));
  napi_set_named_property(env, obj, "clockFlowing", MakeBool(env, s.clockFlowing));
  napi_set_named_property(env, obj, "backend", MakeString(env, s.backend));
  napi_set_named_property(env, obj, "deviceId", MakeString(env, s.deviceId));
  napi_set_named_property(env, obj, "deviceName", MakeString(env, s.deviceName));
  napi_set_named_property(env, obj, "driverName", MakeString(env, s.driverName));
  napi_set_named_property(env, obj, "currentTimeSec", MakeDouble(env, s.currentTimeSec));
  napi_set_named_property(env, obj, "durationSec", MakeDouble(env, s.durationSec));
  napi_set_named_property(env, obj, "sourceSampleRateHz", MakeUint32(env, s.sourceSampleRateHz));
  napi_set_named_property(env, obj, "sourceBitDepth", MakeUint32(env, s.sourceBitDepth));
  napi_set_named_property(env, obj, "sourceChannels", MakeUint32(env, s.sourceChannels));
  napi_set_named_property(env, obj, "sourceCodec", MakeString(env, s.sourceCodec));
  napi_set_named_property(env, obj, "sourceLossless", MakeBool(env, s.sourceLossless));
  napi_set_named_property(env, obj, "outputSampleRateHz", MakeUint32(env, s.outputSampleRateHz));
  napi_set_named_property(env, obj, "outputBitDepth", MakeUint32(env, s.outputBitDepth));
  napi_set_named_property(env, obj, "outputContainerBits", MakeUint32(env, s.outputContainerBits));
  napi_set_named_property(env, obj, "outputChannels", MakeUint32(env, s.outputChannels));
  napi_set_named_property(env, obj, "wireFormat", MakeString(env, s.wireFormat));
  napi_set_named_property(env, obj, "resampled", MakeBool(env, s.resampled));
  napi_set_named_property(env, obj, "channelRemixed", MakeBool(env, s.channelRemixed));
  napi_set_named_property(env, obj, "bufferFrames", MakeUint32(env, s.bufferFrames));
  napi_set_named_property(env, obj, "latencyMs", MakeDouble(env, s.latencyMs));
  napi_set_named_property(env, obj, "ringLatencyMs", MakeDouble(env, s.ringLatencyMs));
  napi_set_named_property(env, obj, "trackGeneration", MakeUint32(env, s.trackGeneration));
  napi_set_named_property(env, obj, "error", MakeString(env, s.error));
  return obj;
}

static napi_value ListDevicesJs(napi_env env, napi_callback_info info) {
  auto* inst = GetAddonInstance(env);
  bool forceRefresh = false;
  size_t argc = 1;
  napi_value argv[1]{};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc >= 1) {
    napi_valuetype t = napi_undefined;
    if (napi_typeof(env, argv[0], &t) == napi_ok && t == napi_object) {
      forceRefresh = GetBoolProp(env, argv[0], "refresh", false);
    } else if (t == napi_boolean) {
      napi_get_value_bool(env, argv[0], &forceRefresh);
    }
  }
  bool busy = inst && inst->session && inst->session->isHardwareBusy();
  auto devices = EnumerateOutputDevices(forceRefresh, busy);
  napi_value arr = nullptr;
  napi_create_array_with_length(env, devices.size(), &arr);
  for (size_t i = 0; i < devices.size(); ++i) {
    const auto& d = devices[i];
    napi_value item = nullptr;
    napi_create_object(env, &item);
    napi_set_named_property(env, item, "id", MakeString(env, d.id));
    napi_set_named_property(env, item, "name", MakeString(env, d.name));
    napi_set_named_property(env, item, "backend", MakeString(env, d.backend));
    napi_set_named_property(env, item, "kind", MakeString(env, d.kind));
    napi_set_named_property(env, item, "enumerator", MakeString(env, d.enumerator));
    napi_set_named_property(env, item, "isDefault", MakeBool(env, d.isDefault));
    napi_set_named_property(env, item, "isExternal", MakeBool(env, d.isExternal));
    napi_set_named_property(env, item, "isBluetooth", MakeBool(env, d.isBluetooth));
    napi_set_named_property(env, item, "supportsControlPanel", MakeBool(env, d.supportsControlPanel));
    napi_set_named_property(env, item, "defaultSampleRateHz", MakeUint32(env, d.defaultSampleRateHz));
    napi_set_named_property(env, item, "defaultChannels", MakeUint32(env, d.defaultChannels));
    napi_set_named_property(env, item, "defaultBitDepth", MakeUint32(env, d.defaultBitDepth));
    napi_set_element(env, arr, static_cast<uint32_t>(i), item);
  }
  return arr;
}

static napi_value OpenControlPanelJs(napi_env env, napi_callback_info info) {
  auto* inst = GetAddonInstance(env);
  size_t argc = 1;
  napi_value argv[1]{};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);

  std::string deviceId;
  if (argc >= 1) {
    napi_valuetype t = napi_undefined;
    if (napi_typeof(env, argv[0], &t) == napi_ok && t == napi_object) {
      deviceId = TrimAscii(GetStringProp(env, argv[0], "deviceId"));
    } else if (t == napi_string) {
      size_t len = 0;
      napi_get_value_string_utf8(env, argv[0], nullptr, 0, &len);
      deviceId.assign(len, '\0');
      napi_get_value_string_utf8(env, argv[0], deviceId.data(), len + 1, &len);
      deviceId = TrimAscii(deviceId);
    }
  }

  AsioDriverRecord drv{};
  std::string err;
  bool found = false;
  if (!deviceId.empty()) {
    found = AsioDiscoveryCache::findById(deviceId, drv, false) || AsioDiscoveryCache::findById(deviceId, drv, true);
  } else {
    auto all = AsioDiscoveryCache::list(false, false);
    if (all.empty()) all = AsioDiscoveryCache::list(true, false);
    if (!all.empty()) {
      drv = all.front();
      found = true;
    }
  }

  bool ok = false;
  if (!found) {
    err = "No matching ASIO driver found";
  } else {
    AsioOutputBackend* activeAsio = (inst && inst->session) ? inst->session->activeAsioBackend() : nullptr;
    ok = AsioOutputBackend::openControlPanel(drv, activeAsio, err);
  }

  napi_value res = nullptr;
  napi_create_object(env, &res);
  napi_set_named_property(env, res, "ok", MakeBool(env, ok));
  napi_set_named_property(env, res, "error", MakeString(env, err));
  return res;
}

static napi_value StartJs(napi_env env, napi_callback_info info) {
  auto* inst = GetAddonInstance(env);
  size_t argc = 1;
  napi_value argv[1]{};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1 || !inst || !inst->session) {
    napi_throw_type_error(env, nullptr, "Expected options object");
    return nullptr;
  }

  std::string path = GetStringProp(env, argv[0], "path");
  std::string deviceId = GetStringProp(env, argv[0], "deviceId");
  std::string backend = GetStringProp(env, argv[0], "backend");
  double startSec = GetDoubleProp(env, argv[0], "startSec", 0.0);
  bool paused = GetBoolProp(env, argv[0], "paused", false);
  double volume = GetDoubleProp(env, argv[0], "volume", 1.0);
  uint32_t gen = GetUint32Prop(env, argv[0], "trackGeneration", 0);
  auto memBytes = ExtractBytesProp(env, argv[0]);

  std::string err;
  bool ok = inst->session->start(path, std::move(memBytes), deviceId, backend, startSec, paused, volume, gen, err);

  napi_value res = nullptr;
  napi_create_object(env, &res);
  napi_set_named_property(env, res, "ok", MakeBool(env, ok));
  napi_set_named_property(env, res, "error", MakeString(env, err));
  napi_set_named_property(env, res, "state", SnapshotToJs(env, inst->session->state()));
  return res;
}

struct StartAsyncWork {
  napi_async_work work = nullptr;
  napi_deferred deferred = nullptr;
  AddonInstance* inst = nullptr;
  std::string path;
  std::vector<uint8_t> bytes;
  std::string deviceId;
  std::string backend;
  double startSec = 0.0;
  bool paused = false;
  double volume = 1.0;
  uint32_t trackGeneration = 0;
  bool ok = false;
  std::string error;
  ExclusiveStateSnapshot state;
};

static void ExecuteStartAsync(napi_env, void* data) {
  auto* w = static_cast<StartAsyncWork*>(data);
  if (!w->inst || !w->inst->session) {
    w->ok = false;
    w->error = "Audio session uninitialized";
    return;
  }
  w->ok = w->inst->session->start(
      w->path, std::move(w->bytes), w->deviceId, w->backend, w->startSec, w->paused, w->volume, w->trackGeneration, w->error);
  w->state = w->inst->session->state();
}

static void CompleteStartAsync(napi_env env, napi_status, void* data) {
  auto* w = static_cast<StartAsyncWork*>(data);
  napi_value res = nullptr;
  napi_create_object(env, &res);
  napi_set_named_property(env, res, "ok", MakeBool(env, w->ok));
  napi_set_named_property(env, res, "error", MakeString(env, w->error));
  napi_set_named_property(env, res, "state", SnapshotToJs(env, w->state));
  napi_resolve_deferred(env, w->deferred, res);
  napi_delete_async_work(env, w->work);
  delete w;
}

static napi_value StartAsyncJs(napi_env env, napi_callback_info info) {
  auto* inst = GetAddonInstance(env);
  size_t argc = 1;
  napi_value argv[1]{};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1 || !inst) {
    napi_throw_type_error(env, nullptr, "Expected options object");
    return nullptr;
  }

  auto* w = new StartAsyncWork();
  w->inst = inst;
  w->path = GetStringProp(env, argv[0], "path");
  w->deviceId = GetStringProp(env, argv[0], "deviceId");
  w->backend = GetStringProp(env, argv[0], "backend");
  w->startSec = GetDoubleProp(env, argv[0], "startSec", 0.0);
  w->paused = GetBoolProp(env, argv[0], "paused", false);
  w->volume = GetDoubleProp(env, argv[0], "volume", 1.0);
  w->trackGeneration = GetUint32Prop(env, argv[0], "trackGeneration", 0);
  w->bytes = ExtractBytesProp(env, argv[0]);

  napi_value promise = nullptr;
  napi_create_promise(env, &w->deferred, &promise);
  napi_value name = MakeString(env, "wasapi_start");
  napi_create_async_work(env, nullptr, name, ExecuteStartAsync, CompleteStartAsync, w, &w->work);
  napi_queue_async_work(env, w->work);
  return promise;
}

struct StopAsyncWork {
  napi_async_work work = nullptr;
  napi_deferred deferred = nullptr;
  AddonInstance* inst = nullptr;
};

static void ExecuteStopAsync(napi_env, void* data) {
  auto* w = static_cast<StopAsyncWork*>(data);
  if (w->inst && w->inst->session) {
    w->inst->session->stop(false);
  }
}

static void CompleteStopAsync(napi_env env, napi_status, void* data) {
  auto* w = static_cast<StopAsyncWork*>(data);
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  napi_resolve_deferred(env, w->deferred, undef);
  napi_delete_async_work(env, w->work);
  delete w;
}

static napi_value StopAsyncJs(napi_env env, napi_callback_info) {
  auto* inst = GetAddonInstance(env);
  auto* w = new StopAsyncWork();
  w->inst = inst;
  napi_value promise = nullptr;
  napi_create_promise(env, &w->deferred, &promise);
  napi_value name = MakeString(env, "wasapi_stop");
  napi_create_async_work(env, nullptr, name, ExecuteStopAsync, CompleteStopAsync, w, &w->work);
  napi_queue_async_work(env, w->work);
  return promise;
}

static napi_value PauseJs(napi_env env, napi_callback_info) {
  auto* inst = GetAddonInstance(env);
  if (inst && inst->session) inst->session->pause();
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value ResumeJs(napi_env env, napi_callback_info) {
  auto* inst = GetAddonInstance(env);
  if (inst && inst->session) inst->session->resume();
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value SetVolumeJs(napi_env env, napi_callback_info info) {
  auto* inst = GetAddonInstance(env);
  size_t argc = 1;
  napi_value argv[1]{};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  double vol = 1.0;
  if (argc >= 1) napi_get_value_double(env, argv[0], &vol);
  if (inst && inst->session) inst->session->setVolume(vol);
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value SeekJs(napi_env env, napi_callback_info info) {
  auto* inst = GetAddonInstance(env);
  size_t argc = 1;
  napi_value argv[1]{};
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  double sec = 0.0;
  if (argc >= 1) napi_get_value_double(env, argv[0], &sec);
  if (inst && inst->session) inst->session->seek(sec);
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value StopJs(napi_env env, napi_callback_info) {
  auto* inst = GetAddonInstance(env);
  if (inst && inst->session) inst->session->stop(false);
  napi_value undef = nullptr;
  napi_get_undefined(env, &undef);
  return undef;
}

static napi_value GetStateJs(napi_env env, napi_callback_info) {
  auto* inst = GetAddonInstance(env);
  if (!inst || !inst->session) return SnapshotToJs(env, ExclusiveStateSnapshot{});
  return SnapshotToJs(env, inst->session->state());
}

static napi_value Init(napi_env env, napi_value exports) {
  auto* inst = new AddonInstance();
  napi_set_instance_data(env, inst, nullptr, nullptr);
  napi_add_env_cleanup_hook(env, CleanupHook, inst);

  napi_property_descriptor descs[] = {
    {"listDevices", nullptr, ListDevicesJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"openControlPanel", nullptr, OpenControlPanelJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"start", nullptr, StartJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"startAsync", nullptr, StartAsyncJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"pause", nullptr, PauseJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"resume", nullptr, ResumeJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"setVolume", nullptr, SetVolumeJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"seek", nullptr, SeekJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stop", nullptr, StopJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stopAsync", nullptr, StopAsyncJs, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"getState", nullptr, GetStateJs, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(descs) / sizeof(descs[0]), descs);
  return exports;
}

}  // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
