import { InferenceSession, Tensor } from 'onnxruntime-node';
import { separate } from './mdx';

let session: InferenceSession | undefined;
process.parentPort.on('message', async ({ data }) => {
  try {
    session ??= await InferenceSession.create(data.modelPath as string, {
      executionProviders: ['dml'],
      executionMode: 'sequential',
      enableMemPattern: false,
    });
    const model = session;
    const pcm = await separate(data.pcm, async input => {
      const tensor = new Tensor('float32', input, [1, 4, 2048, 256]);
      const result = await model.run({ [model.inputNames[0]!]: tensor });
      return result[model.outputNames[0]!]!.data as Float32Array;
    }, data.offset, data.count);
    process.parentPort.postMessage(pcm);
  } catch (error) {
    process.parentPort.postMessage(String(error));
  }
});
