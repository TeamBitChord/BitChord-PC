#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

namespace bitchord::audio {

enum class WireSampleFormat {
  I16,       // 16-bit signed LE (WASAPI / ASIOSTInt16LSB)
  I24,       // 24-bit packed signed LE (WASAPI / ASIOSTInt24LSB)
  I24In32,   // 24-bit MSB-justified in 32-bit LE container, low byte 0x00 (WASAPI)
  I16In32,   // 16-bit MSB-justified in 32-bit LE container (WASAPI)
  I16In24,   // 16-bit MSB-justified in 24-bit LE container (WASAPI)
  I32,       // 32-bit signed LE (WASAPI / ASIOSTInt32LSB)
  F32,       // 32-bit IEEE float LE (WASAPI / ASIOSTFloat32LSB)
  F64,       // 64-bit IEEE float LE (ASIOSTFloat64LSB)
  I16BE,     // 16-bit signed BE (ASIOSTInt16MSB)
  I24BE,     // 24-bit packed signed BE (ASIOSTInt24MSB)
  I32BE,     // 32-bit signed BE (ASIOSTInt32MSB)
  F32BE,     // 32-bit IEEE float BE (ASIOSTFloat32MSB)
  F64BE,     // 64-bit IEEE float BE (ASIOSTFloat64MSB)
  I32Lsb16,  // 32-bit LE container, 16-bit LSB-justified (ASIOSTInt32LSB16)
  I32Lsb18,  // 32-bit LE container, 18-bit LSB-justified (ASIOSTInt32LSB18)
  I32Lsb20,  // 32-bit LE container, 20-bit LSB-justified (ASIOSTInt32LSB20)
  I32Lsb24,  // 32-bit LE container, 24-bit LSB-justified (ASIOSTInt32LSB24)
  I32Msb16,  // 32-bit BE container, 16-bit LSB-justified (ASIOSTInt32MSB16)
  I32Msb18,  // 32-bit BE container, 18-bit LSB-justified (ASIOSTInt32MSB18)
  I32Msb20,  // 32-bit BE container, 20-bit LSB-justified (ASIOSTInt32MSB20)
  I32Msb24,  // 32-bit BE container, 24-bit LSB-justified (ASIOSTInt32MSB24)
};

enum class SourceSampleFormat {
  I16,
  I24,
  I32,
  F32,
};

inline uint16_t WireContainerBits(WireSampleFormat fmt) {
  switch (fmt) {
    case WireSampleFormat::I16:
    case WireSampleFormat::I16BE:
      return 16;
    case WireSampleFormat::I24:
    case WireSampleFormat::I16In24:
    case WireSampleFormat::I24BE:
      return 24;
    case WireSampleFormat::F64:
    case WireSampleFormat::F64BE:
      return 64;
    default:
      return 32;
  }
}

inline uint16_t WireContainerBytes(WireSampleFormat fmt) {
  return static_cast<uint16_t>(WireContainerBits(fmt) / 8);
}

inline uint16_t WireValidBits(WireSampleFormat fmt) {
  switch (fmt) {
    case WireSampleFormat::I16:
    case WireSampleFormat::I16BE:
    case WireSampleFormat::I16In32:
    case WireSampleFormat::I16In24:
    case WireSampleFormat::I32Lsb16:
    case WireSampleFormat::I32Msb16:
      return 16;
    case WireSampleFormat::I32Lsb18:
    case WireSampleFormat::I32Msb18:
      return 18;
    case WireSampleFormat::I32Lsb20:
    case WireSampleFormat::I32Msb20:
      return 20;
    case WireSampleFormat::I24:
    case WireSampleFormat::I24BE:
    case WireSampleFormat::I24In32:
    case WireSampleFormat::I32Lsb24:
    case WireSampleFormat::I32Msb24:
      return 24;
    case WireSampleFormat::I32:
    case WireSampleFormat::I32BE:
    case WireSampleFormat::F32:
    case WireSampleFormat::F32BE:
      return 32;
    case WireSampleFormat::F64:
    case WireSampleFormat::F64BE:
      return 64;
  }
  return 16;
}

// Exact lossless integer-equivalent precision bits for bit-perfect gating.
inline uint16_t WirePrecisionBits(WireSampleFormat fmt) {
  switch (fmt) {
    case WireSampleFormat::I16:
    case WireSampleFormat::I16BE:
    case WireSampleFormat::I16In32:
    case WireSampleFormat::I16In24:
    case WireSampleFormat::I32Lsb16:
    case WireSampleFormat::I32Msb16:
      return 16;
    case WireSampleFormat::I32Lsb18:
    case WireSampleFormat::I32Msb18:
      return 18;
    case WireSampleFormat::I32Lsb20:
    case WireSampleFormat::I32Msb20:
      return 20;
    case WireSampleFormat::I24:
    case WireSampleFormat::I24BE:
    case WireSampleFormat::I24In32:
    case WireSampleFormat::I32Lsb24:
    case WireSampleFormat::I32Msb24:
    case WireSampleFormat::I32:
    case WireSampleFormat::I32BE:
    case WireSampleFormat::F32:
    case WireSampleFormat::F32BE:
      return 24;
    case WireSampleFormat::F64:
    case WireSampleFormat::F64BE:
      return 53;
  }
  return 16;
}

inline const char* WireFormatName(WireSampleFormat fmt) {
  switch (fmt) {
    case WireSampleFormat::I16: return "I16";
    case WireSampleFormat::I24: return "I24";
    case WireSampleFormat::I24In32: return "I24In32";
    case WireSampleFormat::I16In32: return "I16In32";
    case WireSampleFormat::I16In24: return "I16In24";
    case WireSampleFormat::I32: return "I32";
    case WireSampleFormat::F32: return "F32";
    case WireSampleFormat::F64: return "F64";
    case WireSampleFormat::I16BE: return "I16BE";
    case WireSampleFormat::I24BE: return "I24BE";
    case WireSampleFormat::I32BE: return "I32BE";
    case WireSampleFormat::F32BE: return "F32BE";
    case WireSampleFormat::F64BE: return "F64BE";
    case WireSampleFormat::I32Lsb16: return "I32Lsb16";
    case WireSampleFormat::I32Lsb18: return "I32Lsb18";
    case WireSampleFormat::I32Lsb20: return "I32Lsb20";
    case WireSampleFormat::I32Lsb24: return "I32Lsb24";
    case WireSampleFormat::I32Msb16: return "I32Msb16";
    case WireSampleFormat::I32Msb18: return "I32Msb18";
    case WireSampleFormat::I32Msb20: return "I32Msb20";
    case WireSampleFormat::I32Msb24: return "I32Msb24";
  }
  return "Unknown";
}

inline bool WireFormatIsFloat(WireSampleFormat fmt) {
  return fmt == WireSampleFormat::F32 || fmt == WireSampleFormat::F64 ||
         fmt == WireSampleFormat::F32BE || fmt == WireSampleFormat::F64BE;
}

inline uint32_t SourceSampleBytes(SourceSampleFormat fmt) {
  switch (fmt) {
    case SourceSampleFormat::I16: return 2;
    case SourceSampleFormat::I24: return 3;
    case SourceSampleFormat::I32:
    case SourceSampleFormat::F32: return 4;
  }
  return 2;
}

inline int32_t QuantizeNormalizedToI32(double v) {
  if (!std::isfinite(v)) return 0;
  double clamped = std::clamp(v, -1.0, 1.0);
  double scaled = clamped >= 0.0 ? clamped * 2147483647.0 : clamped * 2147483648.0;
  long long r = std::llround(scaled);
  if (r > 2147483647LL) return 2147483647;
  if (r < -2147483648LL) return -2147483647 - 1;
  return static_cast<int32_t>(r);
}

inline int32_t ReadSourceSampleAsQ32(const uint8_t* s, SourceSampleFormat fmt, double* outNorm = nullptr) {
  switch (fmt) {
    case SourceSampleFormat::I16: {
      int16_t raw = static_cast<int16_t>(static_cast<uint16_t>(s[0]) | (static_cast<uint16_t>(s[1]) << 8));
      if (outNorm) *outNorm = static_cast<double>(raw) / 32768.0;
      return static_cast<int32_t>(static_cast<uint32_t>(static_cast<int32_t>(raw)) << 16);
    }
    case SourceSampleFormat::I24: {
      uint32_t u = static_cast<uint32_t>(s[0]) | (static_cast<uint32_t>(s[1]) << 8) | (static_cast<uint32_t>(s[2]) << 16);
      if (u & 0x800000u) u |= 0xFF000000u;
      int32_t raw = static_cast<int32_t>(u);
      if (outNorm) *outNorm = static_cast<double>(raw) / 8388608.0;
      return static_cast<int32_t>(u << 8);
    }
    case SourceSampleFormat::I32: {
      uint32_t u = static_cast<uint32_t>(s[0]) | (static_cast<uint32_t>(s[1]) << 8) |
                   (static_cast<uint32_t>(s[2]) << 16) | (static_cast<uint32_t>(s[3]) << 24);
      int32_t raw = static_cast<int32_t>(u);
      if (outNorm) *outNorm = static_cast<double>(raw) / 2147483648.0;
      return raw;
    }
    case SourceSampleFormat::F32: {
      float f = 0.0f;
      std::memcpy(&f, s, sizeof(float));
      double norm = std::isfinite(f) ? std::clamp<double>(f, -1.0, 1.0) : 0.0;
      if (outNorm) *outNorm = norm;
      return QuantizeNormalizedToI32(norm);
    }
  }
  if (outNorm) *outNorm = 0.0;
  return 0;
}

inline void StoreU16LE(uint8_t* d, uint16_t v) {
  d[0] = static_cast<uint8_t>(v & 0xFFu);
  d[1] = static_cast<uint8_t>((v >> 8) & 0xFFu);
}

inline void StoreU16BE(uint8_t* d, uint16_t v) {
  d[0] = static_cast<uint8_t>((v >> 8) & 0xFFu);
  d[1] = static_cast<uint8_t>(v & 0xFFu);
}

inline void StoreU24LE(uint8_t* d, uint32_t v) {
  d[0] = static_cast<uint8_t>(v & 0xFFu);
  d[1] = static_cast<uint8_t>((v >> 8) & 0xFFu);
  d[2] = static_cast<uint8_t>((v >> 16) & 0xFFu);
}

inline void StoreU24BE(uint8_t* d, uint32_t v) {
  d[0] = static_cast<uint8_t>((v >> 16) & 0xFFu);
  d[1] = static_cast<uint8_t>((v >> 8) & 0xFFu);
  d[2] = static_cast<uint8_t>(v & 0xFFu);
}

inline void StoreU32LE(uint8_t* d, uint32_t v) {
  d[0] = static_cast<uint8_t>(v & 0xFFu);
  d[1] = static_cast<uint8_t>((v >> 8) & 0xFFu);
  d[2] = static_cast<uint8_t>((v >> 16) & 0xFFu);
  d[3] = static_cast<uint8_t>((v >> 24) & 0xFFu);
}

inline void StoreU32BE(uint8_t* d, uint32_t v) {
  d[0] = static_cast<uint8_t>((v >> 24) & 0xFFu);
  d[1] = static_cast<uint8_t>((v >> 16) & 0xFFu);
  d[2] = static_cast<uint8_t>((v >> 8) & 0xFFu);
  d[3] = static_cast<uint8_t>(v & 0xFFu);
}

inline void WriteQ32ToWire(uint8_t* d, int32_t q32, double norm, WireSampleFormat fmt) {
  uint32_t u32 = static_cast<uint32_t>(q32);
  switch (fmt) {
    case WireSampleFormat::I16:
      StoreU16LE(d, static_cast<uint16_t>(u32 >> 16));
      break;
    case WireSampleFormat::I16BE:
      StoreU16BE(d, static_cast<uint16_t>(u32 >> 16));
      break;
    case WireSampleFormat::I24:
      StoreU24LE(d, u32 >> 8);
      break;
    case WireSampleFormat::I24BE:
      StoreU24BE(d, u32 >> 8);
      break;
    case WireSampleFormat::I16In24:
      StoreU24LE(d, u32 & 0xFFFF00u);
      break;
    case WireSampleFormat::I24In32:
      StoreU32LE(d, u32 & 0xFFFFFF00u);
      break;
    case WireSampleFormat::I16In32:
      StoreU32LE(d, u32 & 0xFFFF0000u);
      break;
    case WireSampleFormat::I32:
      StoreU32LE(d, u32);
      break;
    case WireSampleFormat::I32BE:
      StoreU32BE(d, u32);
      break;
    case WireSampleFormat::I32Lsb16:
      StoreU32LE(d, static_cast<uint32_t>(q32 >> 16));
      break;
    case WireSampleFormat::I32Lsb18:
      StoreU32LE(d, static_cast<uint32_t>(q32 >> 14));
      break;
    case WireSampleFormat::I32Lsb20:
      StoreU32LE(d, static_cast<uint32_t>(q32 >> 12));
      break;
    case WireSampleFormat::I32Lsb24:
      StoreU32LE(d, static_cast<uint32_t>(q32 >> 8));
      break;
    case WireSampleFormat::I32Msb16:
      StoreU32BE(d, static_cast<uint32_t>(q32 >> 16));
      break;
    case WireSampleFormat::I32Msb18:
      StoreU32BE(d, static_cast<uint32_t>(q32 >> 14));
      break;
    case WireSampleFormat::I32Msb20:
      StoreU32BE(d, static_cast<uint32_t>(q32 >> 12));
      break;
    case WireSampleFormat::I32Msb24:
      StoreU32BE(d, static_cast<uint32_t>(q32 >> 8));
      break;
    case WireSampleFormat::F32: {
      float f = static_cast<float>(norm);
      uint32_t bits = 0;
      std::memcpy(&bits, &f, sizeof(bits));
      StoreU32LE(d, bits);
      break;
    }
    case WireSampleFormat::F32BE: {
      float f = static_cast<float>(norm);
      uint32_t bits = 0;
      std::memcpy(&bits, &f, sizeof(bits));
      StoreU32BE(d, bits);
      break;
    }
    case WireSampleFormat::F64: {
      uint64_t bits = 0;
      std::memcpy(&bits, &norm, sizeof(bits));
      StoreU32LE(d, static_cast<uint32_t>(bits & 0xFFFFFFFFull));
      StoreU32LE(d + 4, static_cast<uint32_t>(bits >> 32));
      break;
    }
    case WireSampleFormat::F64BE: {
      uint64_t bits = 0;
      std::memcpy(&bits, &norm, sizeof(bits));
      StoreU32BE(d, static_cast<uint32_t>(bits >> 32));
      StoreU32BE(d + 4, static_cast<uint32_t>(bits & 0xFFFFFFFFull));
      break;
    }
  }
}

// Converts interleaved source frames to interleaved wire frames (WASAPI).
// When source format and wire format match identically at unity gain and matching channels,
// copies directly without touching samples.
inline void ConvertInterleavedFrames(
    const uint8_t* src,
    uint8_t* dst,
    uint32_t frameCount,
    uint32_t srcChannels,
    SourceSampleFormat srcFmt,
    uint32_t dstChannels,
    WireSampleFormat dstFmt,
    double gain = 1.0) {
  if (frameCount == 0 || srcChannels == 0 || dstChannels == 0) return;
  const bool exactGain = (gain == 1.0);
  const bool sameLayout =
      exactGain && srcChannels == dstChannels &&
      ((srcFmt == SourceSampleFormat::I16 && dstFmt == WireSampleFormat::I16) ||
       (srcFmt == SourceSampleFormat::I24 && dstFmt == WireSampleFormat::I24) ||
       (srcFmt == SourceSampleFormat::I32 && dstFmt == WireSampleFormat::I32) ||
       (srcFmt == SourceSampleFormat::F32 && dstFmt == WireSampleFormat::F32));
  if (sameLayout) {
    const size_t totalBytes = static_cast<size_t>(frameCount) * dstChannels * WireContainerBytes(dstFmt);
    std::memcpy(dst, src, totalBytes);
    return;
  }

  const uint32_t srcBytes = SourceSampleBytes(srcFmt);
  const uint32_t dstBytes = WireContainerBytes(dstFmt);
  const size_t srcFrameBytes = static_cast<size_t>(srcChannels) * srcBytes;
  const size_t dstFrameBytes = static_cast<size_t>(dstChannels) * dstBytes;

  for (uint32_t f = 0; f < frameCount; ++f) {
    const uint8_t* sFrame = src + static_cast<size_t>(f) * srcFrameBytes;
    uint8_t* dFrame = dst + static_cast<size_t>(f) * dstFrameBytes;
    if (srcChannels > 1 && dstChannels == 1) {
      double acc = 0.0;
      for (uint32_t c = 0; c < srcChannels; ++c) {
        double norm = 0.0;
        ReadSourceSampleAsQ32(sFrame + static_cast<size_t>(c) * srcBytes, srcFmt, &norm);
        acc += norm;
      }
      double mono = (acc / static_cast<double>(srcChannels)) * gain;
      int32_t q32 = QuantizeNormalizedToI32(mono);
      WriteQ32ToWire(dFrame, q32, mono, dstFmt);
    } else {
      for (uint32_t c = 0; c < dstChannels; ++c) {
        uint32_t sc = (c < srcChannels) ? c : (c % srcChannels);
        double norm = 0.0;
        int32_t q32 = ReadSourceSampleAsQ32(sFrame + static_cast<size_t>(sc) * srcBytes, srcFmt, &norm);
        if (!exactGain) {
          norm *= gain;
          q32 = QuantizeNormalizedToI32(norm);
        }
        WriteQ32ToWire(dFrame + static_cast<size_t>(c) * dstBytes, q32, norm, dstFmt);
      }
    }
  }
}

// Converts interleaved source frames into de-interleaved per-channel ASIO buffers.
inline void ConvertInterleavedToAsioChannels(
    const uint8_t* src,
    void* const* channelPtrs,
    uint32_t frameCount,
    uint32_t srcChannels,
    SourceSampleFormat srcFmt,
    uint32_t dstChannels,
    const WireSampleFormat* dstFmts,
    double gain = 1.0) {
  if (frameCount == 0 || srcChannels == 0 || dstChannels == 0 || !channelPtrs || !dstFmts) return;
  const bool exactGain = (gain == 1.0);
  const uint32_t srcBytes = SourceSampleBytes(srcFmt);
  const size_t srcFrameBytes = static_cast<size_t>(srcChannels) * srcBytes;

  for (uint32_t f = 0; f < frameCount; ++f) {
    const uint8_t* sFrame = src + static_cast<size_t>(f) * srcFrameBytes;
    if (srcChannels > 1 && dstChannels == 1) {
      auto* outBuf = static_cast<uint8_t*>(channelPtrs[0]);
      if (!outBuf) continue;
      double acc = 0.0;
      for (uint32_t c = 0; c < srcChannels; ++c) {
        double norm = 0.0;
        ReadSourceSampleAsQ32(sFrame + static_cast<size_t>(c) * srcBytes, srcFmt, &norm);
        acc += norm;
      }
      double mono = (acc / static_cast<double>(srcChannels)) * gain;
      int32_t q32 = QuantizeNormalizedToI32(mono);
      WriteQ32ToWire(outBuf + static_cast<size_t>(f) * WireContainerBytes(dstFmts[0]), q32, mono, dstFmts[0]);
    } else {
      for (uint32_t c = 0; c < dstChannels; ++c) {
        auto* outBuf = static_cast<uint8_t*>(channelPtrs[c]);
        if (!outBuf) continue;
        uint32_t sc = (c < srcChannels) ? c : (c % srcChannels);
        double norm = 0.0;
        int32_t q32 = ReadSourceSampleAsQ32(sFrame + static_cast<size_t>(sc) * srcBytes, srcFmt, &norm);
        if (!exactGain) {
          norm *= gain;
          q32 = QuantizeNormalizedToI32(norm);
        }
        WriteQ32ToWire(outBuf + static_cast<size_t>(f) * WireContainerBytes(dstFmts[c]), q32, norm, dstFmts[c]);
      }
    }
  }
}

// Stateful Lanczos-3 windowed-sinc resampler for hardware-clock-locked endpoints
// (e.g. Realtek ASIO locked at 48 kHz while playing a 44.1 kHz track).
class WindowedSincResampler {
 public:
  void reset(uint32_t srcRate, uint32_t dstRate, uint32_t channels) {
    srcRate_ = srcRate;
    dstRate_ = dstRate;
    channels_ = channels;
    ratio_ = (dstRate > 0 && srcRate > 0) ? static_cast<double>(srcRate) / static_cast<double>(dstRate) : 1.0;
    phase_ = 0.0;
    history_.assign(static_cast<size_t>(kRadius * 2) * std::max<uint32_t>(1, channels), 0.0);
    histFilled_ = 0;
  }

  // Consumes interleaved SourceSampleFormat frames and emits interleaved F32 frames at dstRate.
  void process(const uint8_t* src, uint32_t srcFrames, SourceSampleFormat srcFmt, std::vector<uint8_t>& outF32) {
    outF32.clear();
    if (srcFrames == 0 || channels_ == 0 || srcRate_ == 0 || dstRate_ == 0) return;
    const uint32_t srcBytes = SourceSampleBytes(srcFmt);
    const size_t totalIn = static_cast<size_t>(kRadius * 2) + srcFrames;
    work_.resize(totalIn * channels_);
    std::copy(history_.begin(), history_.end(), work_.begin());

    for (uint32_t f = 0; f < srcFrames; ++f) {
      for (uint32_t c = 0; c < channels_; ++c) {
        double norm = 0.0;
        ReadSourceSampleAsQ32(src + (static_cast<size_t>(f) * channels_ + c) * srcBytes, srcFmt, &norm);
        work_[(static_cast<size_t>(kRadius * 2) + f) * channels_ + c] = norm;
      }
    }

    const double maxPos = static_cast<double>(kRadius) + static_cast<double>(srcFrames);
    double pos = static_cast<double>(kRadius) + phase_;
    constexpr double kPi = 3.14159265358979323846;

    while (pos + kRadius < totalIn) {
      int center = static_cast<int>(std::floor(pos));
      double frac = pos - static_cast<double>(center);
      for (uint32_t c = 0; c < channels_; ++c) {
        double sum = 0.0;
        double wSum = 0.0;
        for (int k = -kRadius + 1; k <= kRadius; ++k) {
          int idx = center + k;
          if (idx < 0 || idx >= static_cast<int>(totalIn)) continue;
          double x = static_cast<double>(k) - frac;
          double w = 1.0;
          if (std::abs(x) > 1e-9) {
            double pix = kPi * x;
            double pixA = pix / static_cast<double>(kRadius);
            w = (std::sin(pix) / pix) * (std::sin(pixA) / pixA);
          }
          sum += work_[static_cast<size_t>(idx) * channels_ + c] * w;
          wSum += w;
        }
        float outSample = static_cast<float>(wSum > 1e-9 ? std::clamp(sum / wSum, -1.0, 1.0) : 0.0);
        size_t at = outF32.size();
        outF32.resize(at + sizeof(float));
        std::memcpy(outF32.data() + at, &outSample, sizeof(float));
      }
      pos += ratio_;
    }

    phase_ = pos - maxPos;
    const size_t tailStart = totalIn - static_cast<size_t>(kRadius * 2);
    std::copy(
        work_.begin() + static_cast<std::ptrdiff_t>(tailStart * channels_),
        work_.end(),
        history_.begin());
    histFilled_ = kRadius * 2;
  }

 private:
  static constexpr int kRadius = 3;
  uint32_t srcRate_ = 0;
  uint32_t dstRate_ = 0;
  uint32_t channels_ = 0;
  double ratio_ = 1.0;
  double phase_ = 0.0;
  std::vector<double> history_;
  std::vector<double> work_;
  int histFilled_ = 0;
};

struct ContainerProbeResult {
  bool valid = false;
  bool lossless = false;
  std::string codec;
  uint32_t sampleRateHz = 0;
  uint32_t channels = 0;
  uint32_t bitDepth = 0;
  bool isFloat = false;
};

inline uint32_t ReadBE32(const uint8_t* p) {
  return (static_cast<uint32_t>(p[0]) << 24) |
         (static_cast<uint32_t>(p[1]) << 16) |
         (static_cast<uint32_t>(p[2]) << 8) |
         static_cast<uint32_t>(p[3]);
}

inline uint32_t ReadLE32(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) |
         (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) |
         (static_cast<uint32_t>(p[3]) << 24);
}

inline uint16_t ReadLE16(const uint8_t* p) {
  return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

inline bool ParseFlacStreamInfo(const uint8_t* si, size_t len, ContainerProbeResult& out) {
  if (!si || len < 18) return false;
  uint32_t rate = (static_cast<uint32_t>(si[10]) << 12) |
                  (static_cast<uint32_t>(si[11]) << 4) |
                  (static_cast<uint32_t>(si[12]) >> 4);
  uint32_t channels = ((si[12] >> 1) & 0x07u) + 1u;
  // Explicit outer parens before + 1: without them, 0x1F computes 16 instead of 32.
  uint32_t bitDepth = (((si[12] & 0x01u) << 4) | (si[13] >> 4)) + 1u;
  if (rate == 0 || channels == 0) return false;
  out.valid = true;
  out.lossless = true;
  out.codec = "FLAC";
  out.sampleRateHz = rate;
  out.channels = channels;
  out.bitDepth = bitDepth;
  out.isFloat = false;
  return true;
}

inline ContainerProbeResult ProbeAudioContainerBytes(const uint8_t* data, size_t len) {
  ContainerProbeResult out{};
  if (!data || len < 12) return out;

  // 1. Native FLAC
  if (std::memcmp(data, "fLaC", 4) == 0) {
    size_t pos = 4;
    while (pos + 4 <= len) {
      uint8_t hdr = data[pos];
      uint32_t blockLen = (static_cast<uint32_t>(data[pos + 1]) << 16) |
                          (static_cast<uint32_t>(data[pos + 2]) << 8) |
                          static_cast<uint32_t>(data[pos + 3]);
      pos += 4;
      if (pos + blockLen > len) break;
      if ((hdr & 0x7Fu) == 0) {
        ParseFlacStreamInfo(data + pos, blockLen, out);
        return out;
      }
      pos += blockLen;
      if (hdr & 0x80u) break;
    }
    return out;
  }

  // 2. RIFF / WAVE
  if (std::memcmp(data, "RIFF", 4) == 0 && std::memcmp(data + 8, "WAVE", 4) == 0) {
    size_t pos = 12;
    while (pos + 8 <= len) {
      uint32_t chunkSize = ReadLE32(data + pos + 4);
      const uint8_t* chunkData = data + pos + 8;
      if (pos + 8 + chunkSize > len) break;
      if (std::memcmp(data + pos, "fmt ", 4) == 0 && chunkSize >= 16) {
        uint16_t tag = ReadLE16(chunkData);
        uint16_t ch = ReadLE16(chunkData + 2);
        uint32_t rate = ReadLE32(chunkData + 4);
        uint16_t bits = ReadLE16(chunkData + 14);
        if (tag == 0xFFFE && chunkSize >= 40) {
          uint16_t valid = ReadLE16(chunkData + 18);
          if (valid > 0) bits = valid;
          uint16_t subTag = ReadLE16(chunkData + 24);
          tag = subTag;
        }
        if ((tag == 1 || tag == 3) && rate > 0 && ch > 0) {
          out.valid = true;
          out.lossless = true;
          out.codec = (tag == 3) ? "PCM-Float" : "WAV";
          out.sampleRateHz = rate;
          out.channels = ch;
          out.bitDepth = bits;
          out.isFloat = (tag == 3);
        }
        return out;
      }
      pos += 8 + chunkSize + (chunkSize & 1u);
    }
    return out;
  }

  // 3. ISO Base Media / MP4 / M4A (`ftyp`)
  if (std::memcmp(data + 4, "ftyp", 4) == 0) {
    auto findBox = [&](size_t start, size_t end, const char* fourcc, size_t& cStart, size_t& cEnd) -> bool {
      size_t p = start;
      while (p + 8 <= end) {
        uint64_t sz = ReadBE32(data + p);
        size_t hdr = 8;
        if (sz == 1 && p + 16 <= end) {
          sz = (static_cast<uint64_t>(ReadBE32(data + p + 8)) << 32) | ReadBE32(data + p + 12);
          hdr = 16;
        } else if (sz == 0) {
          sz = end - p;
        }
        if (sz < hdr || p + sz > end) break;
        if (std::memcmp(data + p + 4, fourcc, 4) == 0) {
          cStart = p + hdr;
          cEnd = static_cast<size_t>(p + sz);
          return true;
        }
        p += static_cast<size_t>(sz);
      }
      return false;
    };

    size_t moovS = 0, moovE = 0;
    if (!findBox(0, len, "moov", moovS, moovE)) return out;
    size_t p = moovS;
    while (p + 8 <= moovE) {
      uint64_t sz = ReadBE32(data + p);
      if (sz < 8 || p + sz > moovE) break;
      if (std::memcmp(data + p + 4, "trak", 4) == 0) {
        size_t mdiaS = 0, mdiaE = 0, minfS = 0, minfE = 0, stblS = 0, stblE = 0, stsdS = 0, stsdE = 0;
        if (findBox(p + 8, static_cast<size_t>(p + sz), "mdia", mdiaS, mdiaE) &&
            findBox(mdiaS, mdiaE, "minf", minfS, minfE) &&
            findBox(minfS, minfE, "stbl", stblS, stblE) &&
            findBox(stblS, stblE, "stsd", stsdS, stsdE) &&
            stsdS + 8 <= stsdE) {
          size_t entryPos = stsdS + 8;
          if (entryPos + 8 <= stsdE) {
            uint32_t entrySz = ReadBE32(data + entryPos);
            if (entrySz >= 36 && entryPos + entrySz <= stsdE) {
              if (std::memcmp(data + entryPos + 4, "fLaC", 4) == 0) {
                size_t dflaS = 0, dflaE = 0;
                if (findBox(entryPos + 36, entryPos + entrySz, "dfLa", dflaS, dflaE) && dflaS + 4 < dflaE) {
                  size_t bp = dflaS + 4;
                  if (bp + 4 <= dflaE) {
                    uint8_t bh = data[bp];
                    uint32_t bl = (static_cast<uint32_t>(data[bp + 1]) << 16) |
                                  (static_cast<uint32_t>(data[bp + 2]) << 8) |
                                  static_cast<uint32_t>(data[bp + 3]);
                    if ((bh & 0x7Fu) == 0 && bp + 4 + bl <= dflaE) {
                      ParseFlacStreamInfo(data + bp + 4, bl, out);
                      return out;
                    }
                  }
                }
                out.valid = true;
                out.lossless = true;
                out.codec = "FLAC";
                return out;
              }
              if (std::memcmp(data + entryPos + 4, "alac", 4) == 0) {
                out.valid = true;
                out.lossless = true;
                out.codec = "ALAC";
                size_t alacS = 0, alacE = 0;
                if (findBox(entryPos + 36, entryPos + entrySz, "alac", alacS, alacE)) {
                  size_t cookie = alacS;
                  if (cookie + 28 <= alacE) {
                    // FullBox header (4 bytes) + 24-byte ALACSpecificConfig
                    uint8_t bitDepth = data[cookie + 4 + 5];
                    uint8_t channels = data[cookie + 4 + 9];
                    uint32_t rate = ReadBE32(data + cookie + 4 + 20);
                    if (bitDepth == 16 || bitDepth == 20 || bitDepth == 24 || bitDepth == 32) {
                      out.bitDepth = bitDepth;
                    }
                    if (channels > 0) out.channels = channels;
                    if (rate > 0) out.sampleRateHz = rate;
                  }
                }
                return out;
              }
              if (std::memcmp(data + entryPos + 4, "mp4a", 4) == 0) {
                out.valid = true;
                out.lossless = false;
                out.codec = "AAC";
                return out;
              }
              if (std::memcmp(data + entryPos + 4, "ec-3", 4) == 0 ||
                  std::memcmp(data + entryPos + 4, "ac-3", 4) == 0) {
                out.valid = true;
                out.lossless = false;
                out.codec = "E-AC-3";
                return out;
              }
            }
          }
        }
      }
      p += static_cast<size_t>(sz);
    }
  }

  return out;
}

}  // namespace bitchord::audio
