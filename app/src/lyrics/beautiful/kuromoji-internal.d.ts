// Kuromoji's package entry only exposes a builder; our browser loader builds the
// tokenizer from the package's internal modules so it can tolerate dictionary
// files that a static server already decoded (Content-Encoding: gzip).
declare module '@sglkc/kuromoji/src/Tokenizer.js' {
  import type { KuromojiTokenizer } from './romanize';
  const Tokenizer: new (dictionaries: unknown) => KuromojiTokenizer;
  export default Tokenizer;
}

declare module '@sglkc/kuromoji/src/dict/DynamicDictionaries.js' {
  const DynamicDictionaries: new () => {
    loadTrie(base: Int32Array, check: Int32Array): unknown;
    loadTokenInfoDictionaries(tokenInfo: Uint8Array, pos: Uint8Array, tokenMap: Uint8Array): unknown;
    loadConnectionCosts(costs: Int16Array): unknown;
    loadUnknownDictionaries(
      unknown: Uint8Array,
      pos: Uint8Array,
      map: Uint8Array,
      char: Uint8Array,
      compat: Uint32Array,
      invoke: Uint8Array,
    ): unknown;
  };
  export default DynamicDictionaries;
}
