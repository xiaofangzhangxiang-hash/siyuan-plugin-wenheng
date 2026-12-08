# Third-party notices

The plugin API and lifecycle integration follow SiYuan plugin-sample, commit 46a7e96180c3f7fbce44e277208fcddb1c924a7a (MIT, Vanessa). Its original MIT notice is retained in LICENSE. Wenheng's original typography and settings code is distributed under the same MIT terms.

SiYuan, Neo and Neo+ are compatibility targets, not bundled source or runtime libraries. Research snapshots and original application files are excluded from the package. No third-party font binaries are redistributed.

Development/build tools are not runtime dependencies. fflate 0.8.3 (MIT, Arjun Barrett) is used by the build script to produce the ZIP only. esbuild, TypeScript and the SiYuan SDK are development dependencies; see package-lock.json for exact resolved versions.

Local compatibility fixtures additionally exercise Callout Enhance 0.3.7 and Sidebar Memo 0.2.4. Their original files remain outside the distributable. linkedom 0.18.15 (ISC) is used for isolated unit tests only; TypeScript 6.0.3 is Apache-2.0, and esbuild 0.28.2 is MIT. The siyuan 1.2.9 package supplies build-time API declarations; the runtime module is provided by the host and excluded from the bundle.
