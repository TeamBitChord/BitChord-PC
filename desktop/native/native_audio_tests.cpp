#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <vector>

#include "asio_backend.hpp"
#include "pcm_format.hpp"
#include "ring_buffer.hpp"

using namespace bitchord::audio;

static void TestI16ToI24In32All65536Codes() {
  for (int32_t s = -32768; s <= 32767; ++s) {
    int16_t sample = static_cast<int16_t>(s);
    uint8_t src[2]{
        static_cast<uint8_t>(static_cast<uint16_t>(sample) & 0xFFu),
        static_cast<uint8_t>((static_cast<uint16_t>(sample) >> 8) & 0xFFu),
    };
    uint8_t dst[4]{0xAA, 0xBB, 0xCC, 0xDD};
    ConvertInterleavedFrames(src, dst, 1, 1, SourceSampleFormat::I16, 1, WireSampleFormat::I24In32, 1.0);
    assert(dst[0] == 0x00);
    assert(dst[1] == 0x00);
    assert(dst[2] == src[0]);
    assert(dst[3] == src[1]);
  }
}

static void TestContainerStrideAndWirePrecision() {
  assert(WireContainerBytes(WireSampleFormat::I24In32) == 4);
  assert(WireContainerBytes(WireSampleFormat::I32Lsb24) == 4);
  assert(WireContainerBytes(WireSampleFormat::I32Msb24) == 4);
  assert(WireContainerBytes(WireSampleFormat::I24) == 3);
  assert(WireContainerBytes(WireSampleFormat::I16) == 2);
  assert(WireContainerBytes(WireSampleFormat::F64) == 8);

  assert(WirePrecisionBits(WireSampleFormat::I16) == 16);
  assert(WirePrecisionBits(WireSampleFormat::I32Lsb16) == 16);
  assert(WirePrecisionBits(WireSampleFormat::I32Msb16) == 16);
  assert(WirePrecisionBits(WireSampleFormat::I32Lsb18) == 18);
  assert(WirePrecisionBits(WireSampleFormat::I32Msb18) == 18);
  assert(WirePrecisionBits(WireSampleFormat::I32Lsb20) == 20);
  assert(WirePrecisionBits(WireSampleFormat::I32Msb20) == 20);
  assert(WirePrecisionBits(WireSampleFormat::I24) == 24);
  assert(WirePrecisionBits(WireSampleFormat::I24In32) == 24);
  assert(WirePrecisionBits(WireSampleFormat::I32Lsb24) == 24);
  assert(WirePrecisionBits(WireSampleFormat::I32Msb24) == 24);
  assert(WirePrecisionBits(WireSampleFormat::I32) == 24);
  assert(WirePrecisionBits(WireSampleFormat::F32) == 24);
  assert(WirePrecisionBits(WireSampleFormat::F64) == 53);
}

static void TestAllAsioEncoders() {
  // 24-bit input value: 0x123456 (positive) and -0x123456 (negative, sign bit set)
  uint8_t src24[6]{
      0x56, 0x34, 0x12,              // frame 0: +0x123456
      0xAA, 0xCB, 0xED               // frame 1: -0x123456 (0xEDCBAa)
  };

  auto checkSingle = [&](WireSampleFormat fmt, const std::vector<uint8_t>& expectedF0, const std::vector<uint8_t>& expectedF1) {
    uint8_t out0[16]{};
    uint8_t out1[16]{};
    void* ptrs[1]{out0};
    WireSampleFormat fmts[1]{fmt};
    ConvertInterleavedToAsioChannels(src24, ptrs, 1, 1, SourceSampleFormat::I24, 1, fmts, 1.0);
    assert(std::memcmp(out0, expectedF0.data(), expectedF0.size()) == 0);
    ptrs[0] = out1;
    ConvertInterleavedToAsioChannels(src24 + 3, ptrs, 1, 1, SourceSampleFormat::I24, 1, fmts, 1.0);
    assert(std::memcmp(out1, expectedF1.data(), expectedF1.size()) == 0);
  };

  checkSingle(WireSampleFormat::I16, {0x34, 0x12}, {0xCB, 0xED});
  checkSingle(WireSampleFormat::I16BE, {0x12, 0x34}, {0xED, 0xCB});
  checkSingle(WireSampleFormat::I24, {0x56, 0x34, 0x12}, {0xAA, 0xCB, 0xED});
  checkSingle(WireSampleFormat::I24BE, {0x12, 0x34, 0x56}, {0xED, 0xCB, 0xAA});
  checkSingle(WireSampleFormat::I32, {0x00, 0x56, 0x34, 0x12}, {0x00, 0xAA, 0xCB, 0xED});
  checkSingle(WireSampleFormat::I32BE, {0x12, 0x34, 0x56, 0x00}, {0xED, 0xCB, 0xAA, 0x00});
  checkSingle(WireSampleFormat::I32Lsb24, {0x56, 0x34, 0x12, 0x00}, {0xAA, 0xCB, 0xED, 0xFF});
  checkSingle(WireSampleFormat::I32Msb24, {0x00, 0x12, 0x34, 0x56}, {0xFF, 0xED, 0xCB, 0xAA});
  checkSingle(WireSampleFormat::I32Lsb16, {0x34, 0x12, 0x00, 0x00}, {0xCB, 0xED, 0xFF, 0xFF});
  checkSingle(WireSampleFormat::I32Msb16, {0x00, 0x00, 0x12, 0x34}, {0xFF, 0xFF, 0xED, 0xCB});
  checkSingle(WireSampleFormat::I32Lsb20, {0x45, 0x23, 0x01, 0x00}, {0xBA, 0xDC, 0xFE, 0xFF});
  checkSingle(WireSampleFormat::I32Msb20, {0x00, 0x01, 0x23, 0x45}, {0xFF, 0xFE, 0xDC, 0xBA});
  checkSingle(WireSampleFormat::I32Lsb18, {0xD1, 0x48, 0x00, 0x00}, {0x2E, 0xB7, 0xFF, 0xFF});
  checkSingle(WireSampleFormat::I32Msb18, {0x00, 0x00, 0x48, 0xD1}, {0xFF, 0xFF, 0xB7, 0x2E});

  // Float32 BE/LE and Float64 BE/LE
  double expectNorm = static_cast<double>(0x123456) / 8388608.0;
  float expectF32 = static_cast<float>(expectNorm);
  uint32_t f32Bits = 0;
  std::memcpy(&f32Bits, &expectF32, 4);
  uint8_t f32Out[4]{};
  void* ptrs[1]{f32Out};
  WireSampleFormat f32Fmt[1]{WireSampleFormat::F32};
  ConvertInterleavedToAsioChannels(src24, ptrs, 1, 1, SourceSampleFormat::I24, 1, f32Fmt, 1.0);
  uint32_t gotF32 = 0;
  std::memcpy(&gotF32, f32Out, 4);
  assert(gotF32 == f32Bits);

  WireSampleFormat f32BeFmt[1]{WireSampleFormat::F32BE};
  ConvertInterleavedToAsioChannels(src24, ptrs, 1, 1, SourceSampleFormat::I24, 1, f32BeFmt, 1.0);
  assert(f32Out[0] == ((f32Bits >> 24) & 0xFFu) && f32Out[3] == (f32Bits & 0xFFu));

  uint8_t f64Out[8]{};
  ptrs[0] = f64Out;
  WireSampleFormat f64Fmt[1]{WireSampleFormat::F64};
  ConvertInterleavedToAsioChannels(src24, ptrs, 1, 1, SourceSampleFormat::I24, 1, f64Fmt, 1.0);
  double gotF64 = 0.0;
  std::memcpy(&gotF64, f64Out, 8);
  assert(std::abs(gotF64 - expectNorm) < 1e-12);

  uint64_t f64Bits = 0;
  std::memcpy(&f64Bits, &expectNorm, 8);
  WireSampleFormat f64BeFmt[1]{WireSampleFormat::F64BE};
  ConvertInterleavedToAsioChannels(src24, ptrs, 1, 1, SourceSampleFormat::I24, 1, f64BeFmt, 1.0);
  assert(f64Out[0] == ((f64Bits >> 56) & 0xFFu) && f64Out[7] == (f64Bits & 0xFFu));

  // Verify symmetric I32 quantization for float [-1.0, +1.0]
  assert(QuantizeNormalizedToI32(-1.0) == (-2147483647 - 1));
  assert(QuantizeNormalizedToI32(1.0) == 2147483647);
  assert(QuantizeNormalizedToI32(0.0) == 0);
}

static void TestPickAsioBufferSize() {
  // Honor pref inside [max(16, min), max]
  assert(PickAsioBufferSize(64, 2048, 512, -1) == 512);
  assert(PickAsioBufferSize(16, 1024, 16, -1) == 16);
  // Step powers of two when gran == -1 and pref out of range
  long p2 = PickAsioBufferSize(0, 2048, 0, -1);
  assert(p2 >= 32 && p2 <= 2048 && (p2 & (p2 - 1)) == 0);
  // Linear steps when gran > 0
  long lin = PickAsioBufferSize(128, 1024, 9999, 128);
  assert(lin >= 128 && lin <= 1024 && ((lin - 128) % 128 == 0));
  // Clamp < 32 when driver reports 0
  long z = PickAsioBufferSize(0, 0, 0, 0);
  assert(z >= 32);
  // Fallback candidate list includes pref and min
  auto cands = PickAsioBufferSizeCandidates(64, 2048, 256, -1);
  assert(!cands.empty() && cands.front() == 256);
}

static void TestLockFreeRingAtomicSeekFlush() {
  LockFreePcmRingBuffer ring;
  ring.reset(4, 1024);

  // Pre-seek stale samples
  uint8_t oldData[16]{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16};
  assert(ring.writeSome(oldData, sizeof(oldData)) == sizeof(oldData));

  // Request flush (seek), producer acknowledges cut_write and writes new post-seek samples immediately
  uint64_t req = ring.requestFlush();
  uint8_t dummy[4]{};
  assert(ring.read(dummy, 4) == 0);  // Unacknowledged flush outputs silence without consuming post-seek
  ring.acknowledgeFlushProducer(req);

  uint8_t newData[8]{0xAA, 0xBB, 0xCC, 0xDD, 0x11, 0x22, 0x33, 0x44};
  assert(ring.writeSome(newData, sizeof(newData)) == sizeof(newData));

  // Consumer drains/skips ONLY up to cutCursor_, leaving post-seek audio 100% intact!
  uint8_t out[8]{};
  assert(ring.read(out, sizeof(out)) == sizeof(newData));
  assert(std::memcmp(out, newData, sizeof(newData)) == 0);
  assert(ring.availableRead() == 0);

  // Stream loss stops writes and reads immediately
  ring.markStreamLost();
  assert(ring.writeSome(newData, sizeof(newData)) == 0);
  assert(ring.read(out, sizeof(out)) == 0);
}

static void TestFlac32BitStreamInfoPrecedence() {
  // Construct minimal FLAC header with 32-bit sample width:
  // bitsPerSample - 1 = 31 (0x1F): bit 4 in (b[12] & 0x01) = 1, bits 3..0 in (b[13] >> 4) = 0xF
  uint8_t flac[42]{};
  std::memcpy(flac, "fLaC", 4);
  flac[4] = 0x80;  // last metadata block, type 0 (STREAMINFO)
  flac[7] = 34;    // STREAMINFO length = 34
  uint8_t* si = flac + 8;
  // 96000 Hz = 0x17700: si[10]=0x17, si[11]=0x70, si[12] upper 4 bits=0
  // Stereo (channels=2 -> 1 -> (1<<1)=0x02)
  // Bit depth 32 -> 31 (0x1F) -> low bit of si[12]=1, high nibble of si[13]=0xF0
  si[10] = 0x17;
  si[11] = 0x70;
  si[12] = 0x02 | 0x01;
  si[13] = 0xF0;

  ContainerProbeResult res = ProbeAudioContainerBytes(flac, sizeof(flac));
  assert(res.valid && res.lossless);
  assert(res.codec == "FLAC");
  assert(res.sampleRateHz == 96000);
  assert(res.channels == 2);
  assert(res.bitDepth == 32);  // Would have been 16 without outer parens!
}

int main() {
  TestI16ToI24In32All65536Codes();
  TestContainerStrideAndWirePrecision();
  TestAllAsioEncoders();
  TestPickAsioBufferSize();
  TestLockFreeRingAtomicSeekFlush();
  TestFlac32BitStreamInfoPrecedence();
  std::cout << "All native C++ audio unit tests passed!" << std::endl;
  return 0;
}
