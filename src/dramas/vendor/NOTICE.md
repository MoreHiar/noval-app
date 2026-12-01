The bundled `assets/hongguo/openhongguo.wasm` is built from
[beilunyang/openhongguo](https://github.com/beilunyang/openhongguo), revision
`cac5dbc0e1150c0f93e309d8de68bb483f50f499` (Apache-2.0).
Copyright 2026 beilunyang. See OPENHONGGUO-LICENSE.

Noval modifications: retain the playback `x-medusa` header, as described in
[upstream PR #25](https://github.com/beilunyang/openhongguo/pull/25), and add
the optional device identity request adapter in `scripts/hongguo-wasm/noval.go`.
The SDK executes locally in a WebView and uses React Native for HTTP and storage.
No desktop relay or external signing service is used.

`wasmRuntime.ts` contains Go's WebAssembly runtime (BSD-3-Clause), generated
using Go 1.27.4. See GO-LICENSE. Rebuild with `scripts/build-hongguo-runtime.ps1`.
