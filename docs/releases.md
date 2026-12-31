# N27 releases

N27 targets trusted standalone Node.js projects. The release workflow packages a [standalone inspector](inspect.md), an npm-compatible archive, a Windows ZIP and `SHA256SUMS`. Starting with alpha.16, the optional [TypeScript declaration](inspect.md#use-typescript-without-the-full-package) goes beside the Inspect module. Both full installation packages include pnpm. Install Node.js 22 or newer separately.

> [!WARNING]
> Read the [installation notice](migration.md#preview-then-decide) before migration. Use alpha.10 or later to check store locations set through pnpm configuration. Alpha.6 and earlier can leave dependencies unavailable with conflicting link settings. Alpha.5 and earlier can remove installed development dependencies when production mode becomes active. Keep the original checkout and use a [separate deployment directory](migration.md#production-installs).

## Install from npm

The [npm package](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) uses the same CLI archive as the corresponding GitHub release. If the `n27` command is free, install the stable version with Node.js 22 or newer. The bundled engine works without a global pnpm installation.

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

Use `@9527si/n27@latest` on your next installation to follow stable releases. For offline installation or a local command, use the [verified GitHub archive](#try-the-package-without-changing-global-commands).

## Verify a download

Download the asset and `SHA256SUMS` from the same [GitHub release](https://github.com/9527SI/n27/releases). Match the filename and the entire digest before installing. For example, for the CLI package run one command for your system.

| System | Command |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 .\n27-0.3.0.tgz` |
| macOS | `shasum -a 256 n27-0.3.0.tgz` |
| Linux | `sha256sum n27-0.3.0.tgz` |

For portable use, verify the Windows ZIP, extract it into a fresh folder and run `node n27.mjs --version` there. The [Windows guide](install-windows.zh-CN.md) also covers optional setup.

The tag includes the Inspect digest. For archives, use the [complete checksum table on the default branch](https://github.com/9527SI/n27/blob/main/docs/releases.md#verify-a-download) once public downloads have passed verification.

### [0.3.0](https://github.com/9527SI/n27/releases/tag/v0.3.0)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) | `c2f70a78d8d09e42c7b853be4521e15a5581b18781372c9528199a0e9a98200e` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.d.mts) | `63b5452b1c02684443c20cae40333ada5153a60ddd895c3ffe34b7d4c38e827e` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-0.3.0.tgz) | `22de243db18b22a946d032e1500a10108a10a7a70ee2054c860e9117d2a6b1e2` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-windows-0.3.0.zip) | `192d544b5034944caf1920190009b84a23e43b8174a25f18ff31ca6fa7d1afdb` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.3.0/SHA256SUMS) | `31734be987652cd71d8a32fa7e2831cc79d06435ba5b24e237c4ae919533a533` |

### [0.2.0](https://github.com/9527SI/n27/releases/tag/v0.2.0)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.2.0/n27-inspect-0.2.0.mjs) | `b03fa387023e491b4916e89ccb9e9e0f7c689c1624742cff19571bf4db466a79` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.2.0/n27-inspect-0.2.0.d.mts) | `a1600a8f2b295fb78fd5423a6ddd102478a5bf8800f597d837bc7eecf77e0779` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.2.0/n27-0.2.0.tgz) | `64bc97e0d8f134718f509fdfb44338bcfcc2571dc7000df442823d11df761f1f` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.2.0/n27-windows-0.2.0.zip) | `b435f20ee8bc08ed2bd6c0dabf6153fc96f2d02fac18852ba5ec20bfaa73aadc` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.2.0/SHA256SUMS) | `f379007110390ce29842240bd324f963ad9aa5e52bd43ab3227a7fc9da56bb81` |

### [0.1.0](https://github.com/9527SI/n27/releases/tag/v0.1.0)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0/n27-inspect-0.1.0.mjs) | `b6f8eedd7de6acf0f91b56f3d338197062161b7aacb1154a297255b1b6b0ea85` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.1.0/n27-inspect-0.1.0.d.mts) | `0238779c01d9b833c4272427f28ddbf8f4c47a202a12a61405a23f6ff6637560` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0/n27-0.1.0.tgz) | `db503880b08dd29161385a172e502213cd7506a443113716f24d602526d1b786` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0/n27-windows-0.1.0.zip) | `62f42fa453cbd104d3829dfbe92a474d20f3538047f0da5242fd7c5c56a4350a` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0/SHA256SUMS) | `563767ef9899304de1701046553aa5844b85ac795d602d8f9022cf644c07cec2` |

### [0.1.0-alpha.21](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.21)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.21/n27-inspect-0.1.0-alpha.21.mjs) | `8b27c4ad99ff1f29eaa29c72b027e30bf41b08f67addaf9eaea26b288506dafb` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.21/n27-inspect-0.1.0-alpha.21.d.mts) | `0238779c01d9b833c4272427f28ddbf8f4c47a202a12a61405a23f6ff6637560` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.21/n27-0.1.0-alpha.21.tgz) | `239adff5ba307e773e47f87d3ab34077e38ce0a490ce6b1342c86c230189c2cb` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.21/n27-windows-0.1.0-alpha.21.zip) | `59bd78c7b43b974a4feb372174a8c09a821da0817107a1971892e28d095ff8ca` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.21/SHA256SUMS) | `2f603d0d8b38f9a3f17f4d6e7db66e294a59c0bd1b12619f82988118fcc3f50a` |

### [0.1.0-alpha.19](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.19)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.19/n27-inspect-0.1.0-alpha.19.mjs) | `b9298fc8d2e50b6d9958e4f7a58b0026b7106e6f631858445c11f77f1a0b878e` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.19/n27-inspect-0.1.0-alpha.19.d.mts) | `ee2c56393940497b003c04633f3d37314a7458bf3a006871b47e7007cb5d84c1` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.19/n27-0.1.0-alpha.19.tgz) | `2198b7ff2e363b031dedec048312dbbf31b9cbbba3857bb5e9d64d64a83b8949` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.19/n27-windows-0.1.0-alpha.19.zip) | `c121a9e9fa05de9b83ddf87ff063d2d6587f2b46df0f69c2a77fc2502898873c` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.19/SHA256SUMS) | `28c76e6bd0765b1255c234ffe96fe4f4a80a96ffba1d6832cc2d4792e7d08f96` |

### [0.1.0-alpha.18](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.18)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.18/n27-inspect-0.1.0-alpha.18.mjs) | `787019d328037f6538b536cc2c07b4b94ec9830e8e4ea0164eaa1e7291140798` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.18/n27-inspect-0.1.0-alpha.18.d.mts) | `11e34212a50c512d20caeaf446aa03836552d52e12c40f8978215aa959de0d82` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.18/n27-0.1.0-alpha.18.tgz) | `a2c49f74f356404a245dca41a2f9f021b74ca57804f99ccfce9729d4629b5deb` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.18/n27-windows-0.1.0-alpha.18.zip) | `f144d406674143120cbce797d0641d6909ab61ab74b2414405457602bc584c7d` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.18/SHA256SUMS) | `a9ad2234e5587905e4f420b29ec14e34e42d89e668b63ca0278f3fbe806a46f0` |

### [0.1.0-alpha.17](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.17)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.17/n27-inspect-0.1.0-alpha.17.mjs) | `bcc2596ddf93a82ccdd50d996f804b99b41f89d38a9628802107ccc7b23b40b8` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.17/n27-inspect-0.1.0-alpha.17.d.mts) | `00ae25a72377372e0024dee491f96f991812c69a7f0417e3b1d0d5378e3605c7` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.17/n27-0.1.0-alpha.17.tgz) | `afe99ff0824b9fe7ffa565920e9cf012bfe98945ec32b3e15ee57c918c8ba8ff` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.17/n27-windows-0.1.0-alpha.17.zip) | `1352273b52a6bc2fcd2786ae5e094d8bb369a59ed2d638ac056bfda2f2a8ad28` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.17/SHA256SUMS) | `7e8860c8f0fff78080b665a13b5f66fe6fd7f9bd087379b8af736e995e3200f1` |

### [0.1.0-alpha.16](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.16)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.16/n27-inspect-0.1.0-alpha.16.mjs) | `c2cdcaa1e49d59163908a16f10411cd89ef26a2a30a4fbc1423e62ac7150b208` |
| [TypeScript declaration](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.16/n27-inspect-0.1.0-alpha.16.d.mts) | `f3879dc2f0ba37d8890a58af5e19e53680630ca76db442661286dea8b26b795f` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.16/n27-0.1.0-alpha.16.tgz) | `25c562f45b29083ba525af31618c8efd2dba6a87532248a0b90028ff4d3e03e3` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.16/n27-windows-0.1.0-alpha.16.zip) | `432d4bc42185fe4d4f7ae0b1cb0729decea8b6922409fea4970a0656a7d11579` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.16/SHA256SUMS) | `f02a4d1f346ce035766424532c48186a0ea1279c0f82d199361211cc8f9119c5` |

### [0.1.0-alpha.15](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.15)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.15/n27-inspect-0.1.0-alpha.15.mjs) | `bbc5873334055afa37394de4a92066f97c9ef051332c009715e07d30c61fca9d` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.15/n27-0.1.0-alpha.15.tgz) | `34a6782c24283d5d20b2c0526b0df30cfda31fa900aa8a186b9bafa35863144f` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.15/n27-windows-0.1.0-alpha.15.zip) | `6e9dc6756fd01bccea4634c8a25ee0a9b7df9101f9f25abfc1b942f1bf693696` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.15/SHA256SUMS) | `0bf5bf95e65167c0159f17f17a2380a8906be0f50bfcefc7a5614b4b8ecf71eb` |

### [0.1.0-alpha.14](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.14)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.14/n27-inspect-0.1.0-alpha.14.mjs) | `425bde441dcc10e9621a5bd2ca866c2724d71bc737347e7c0e816469baabea10` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.14/n27-0.1.0-alpha.14.tgz) | `8fc4d4c1658bac49d240116ca4bbac89010ba0d918bd381fff509031b1dfe7c8` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.14/n27-windows-0.1.0-alpha.14.zip) | `395a2a6fdfee220c110bd9c307be4496a683d159b38ba04b5ac2bc6b18bcc257` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.14/SHA256SUMS) | `dfcb377ffd8ac4780cb42585e5fdbad4cbe79b35f0ceb3bc7440105594199dc5` |

### [0.1.0-alpha.13](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.13)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.13/n27-inspect-0.1.0-alpha.13.mjs) | `f1d33e0c9a19e7dde4275c6728aa7a6752b80641bb3c39cb663d5a723017a94d` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.13/n27-0.1.0-alpha.13.tgz) | `773b03d34534843ad5c30f14414fcd259fef0264b78ec0563056d9cfbb8d76cb` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.13/n27-windows-0.1.0-alpha.13.zip) | `0760538b24b7bcdc82367ff3b7bba89203ef08ce477eba676ad34bcb756a48b6` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.13/SHA256SUMS) | `3842f922a6b9e8055a9da7f480e5d43cfc8a4ff43c44e45e1e100e28c5245d5a` |

### [0.1.0-alpha.12](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.12)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.12/n27-inspect-0.1.0-alpha.12.mjs) | `c4ff18f566e987179c5547e96cc25ea4f069e0320fb3b166d04aabe53ebdcee3` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.12/n27-0.1.0-alpha.12.tgz) | `1168e9daa7fe20e9c6f085824040ef5c22c5b491e8c8bf60424c872911e58689` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.12/n27-windows-0.1.0-alpha.12.zip) | `f070cfde1f794a2f7a01374f7e31321e66139dddb8ee166af36b287046629a76` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.12/SHA256SUMS) | `2236df075e1798dbfd70299afb0bcd9d9ba19f1d5c6ea9a3c7b623ec1df60b54` |

### [0.1.0-alpha.11](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.11)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.11/n27-inspect-0.1.0-alpha.11.mjs) | `6564d2fa769f44205cb262d209107e3897c4230ec7caba36b8fe01dc680bb643` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.11/n27-0.1.0-alpha.11.tgz) | `4c9ba603701143294b4643506177cb59bf2626aeed619aff4154d5decc3629a8` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.11/n27-windows-0.1.0-alpha.11.zip) | `acc70bcb8109081b85a60a6f6ed2ad6e1f472adbd4627f5abc595eefb6109377` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.11/SHA256SUMS) | `71d0f35e0349b7c27d1b9b790eb598c5f31808de44f1f59472daa4744a4bf4aa` |

### [0.1.0-alpha.10](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.10)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.10/n27-inspect-0.1.0-alpha.10.mjs) | `f062a4816a8f1fe754b9f29cdf411558133c4d0b4766f98341f482ca450a13d4` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.10/n27-0.1.0-alpha.10.tgz) | `e288db02c4586a1157fd00860b931e2d4cf8586e0fc9100a6be5d62ae14686d1` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.10/n27-windows-0.1.0-alpha.10.zip) | `bdcf8b8a893f68f1e777b754d1e1491ce7ff05fb6ab373f569fba57a75d2248a` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.10/SHA256SUMS) | `ec06f163c3df349bf6132823ceaa053a58fea66291f977cba5f84091bc74b154` |

### [0.1.0-alpha.9](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.9)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.9/n27-inspect-0.1.0-alpha.9.mjs) | `4ded41e80ebd9e83d6f0b34a6e953fe7521203c4ab63a9941491885c53a0c79c` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.9/n27-0.1.0-alpha.9.tgz) | `531094cca055b305b31f44a3633572302438fafa560b46f71a441785432b6630` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.9/n27-windows-0.1.0-alpha.9.zip) | `6861ee04cea8dde0fb830dfa6e026497887f878d59861b816696e7582bb1aff6` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.9/SHA256SUMS) | `a8bb746536ec93994f9c74fc61fa7ca75b0494ba6f166e5aa580f8db4dd98f63` |

### [0.1.0-alpha.8](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.8)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.8/n27-inspect-0.1.0-alpha.8.mjs) | `31f9ed33bd075df4282ddc719b542c421e498847a145310c35c3fcaf98bd51ba` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.8/n27-0.1.0-alpha.8.tgz) | `1449a9c7f09beb169a0fddb8455f4c22004c752c3cbc795a9f35eb59347585ee` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.8/n27-windows-0.1.0-alpha.8.zip) | `be5e635db4488647245e460f3ce416b4e8f7c03ebffd65a8e72dd307d57b4de7` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.8/SHA256SUMS) | `6f5e40e78b2dc3b6e6f724d171f70826f82cd1a12dce319d88de32b3a115ba9c` |

### [0.1.0-alpha.7](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.7)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.7/n27-inspect-0.1.0-alpha.7.mjs) | `eaef03d9d89351448b27dd2efcd5d343f2e98f2e4b8ca40da9b45f9a4f82fb46` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.7/n27-0.1.0-alpha.7.tgz) | `62254aa056dfa67c953fb51c62c35de0db1c7b6201e0985854d2ff24272f09d9` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.7/n27-windows-0.1.0-alpha.7.zip) | `71e991c2a26ae8e82fc5ab4cc2684270122101cbb2299dbb687a575d4c5ddb17` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.7/SHA256SUMS) | `de642dda0f26741084589b5efd836b0fe85745fddc37e16426249b6889565b3c` |

### [0.1.0-alpha.6](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.6)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.6/n27-inspect-0.1.0-alpha.6.mjs) | `7499d18e5dd705202883ca333199f441985351c8eaf1cdb1021964c720cf0f43` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.6/n27-0.1.0-alpha.6.tgz) | `d6c6f518101f0f24012c9092381cbeebf04151874c6d6767dc7c6a6506378b00` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.6/n27-windows-0.1.0-alpha.6.zip) | `131ee74cccb3f0d33880539dd07ec4f92ac9c06da38af45ba2c79f0e86fe76fd` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.6/SHA256SUMS) | `f1dcd87d6a554a480b46017909805bf80c2fe4a41e786bb3f4b3458ec1ff3d0d` |

### [0.1.0-alpha.5](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.5)

| Download | SHA-256 |
| --- | --- |
| [Inspect, single file](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.5/n27-inspect-0.1.0-alpha.5.mjs) | `fec016c5004afebc8be6f9844ddbff70503b2123ba8e1c492061c51c1d829ea6` |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.5/n27-0.1.0-alpha.5.tgz) | `f752208fd87d9c9c0483312079865aa7d2c2d7c924ccc21a4e830e039eef3095` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.5/n27-windows-0.1.0-alpha.5.zip) | `1e97ebd75c5a8a6e96033a0edd665bd87444c777473866b8a1afea1ed5147e7e` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.5/SHA256SUMS) | `d8739055086f85d963ba828609b1f58b04386181cc3e943c53ea7361dfae5bbc` |

### [0.1.0-alpha.4](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.4)

| Download | SHA-256 |
| --- | --- |
| [CLI archive](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.4/n27-0.1.0-alpha.4.tgz) | `84c46a97705db6af71a483b00b31e8ed59b317bd790a02abf3eab13038ba84c6` |
| [Windows ZIP](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.4/n27-windows-0.1.0-alpha.4.zip) | `c85bb04aca2447707029dd5f29bc696ce8cbc156f4caa0b61ff973cfa6f9f502` |
| [SHA256SUMS](https://github.com/9527SI/n27/releases/download/v0.1.0-alpha.4/SHA256SUMS) | `c1b0bba68674ce00167745eb52f165ddc6282243a54d315fdeb0c7f0edfb20ad` |

Keep the verified download and the checksum file from the same release together. Stop if a digest differs.

## Try the package without changing global commands

In an empty directory containing the verified CLI package, run the following. The installation reads the bundled engine and works without a registry connection.

~~~sh
npm install --prefix ./tools --offline --ignore-scripts --no-audit --no-fund ./n27-0.3.0.tgz
node ./tools/node_modules/@9527si/n27/bin/n27.mjs --version
node ./tools/node_modules/@9527si/n27/bin/n27.mjs demo
node ./tools/node_modules/@9527si/n27/bin/n27.mjs audit --redact ../web ../api
~~~

From alpha.19, the npm package name is `@9527si/n27`. The command is still `n27`. With earlier GitHub packages use `./tools/node_modules/n27/bin/n27.mjs` instead. Change the last two paths to your own installed projects. To use a global command instead, first check for an existing `n27` command and then use `npm install -g --ignore-scripts ./n27-0.3.0.tgz`.

## Publish a stable release to npm

The [npm workflow](https://github.com/9527SI/n27/actions/workflows/npm.yml) listens for published GitHub releases. Commits, tags alone, drafts and prereleases do not publish to npm. Use a stable version such as `1.2.3`, with `publishConfig.tag` set to `latest` and a matching Git tag such as `v1.2.3`. Run the platform checks before publishing. Attach the tested `n27-1.2.3.tgz` and `SHA256SUMS` to the draft, then publish it from GitHub. A release created by the repository's default `GITHUB_TOKEN` [cannot trigger a second release workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).

The workflow verifies the hashes from the release event and the checksum file, then checks the scoped name, version, size, bundled pnpm and SHA-512 in an offline npm dry run. Only the publish job can request an OIDC token. Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `@9527si/n27`, repository `9527SI/n27` and workflow `npm.yml`, with permission to publish. No persistent npm token is needed.

After upload, the read-only `registry` job downloads the same release archive and checks the public npm integrity and distribution tag. It allows time for registry caches to refresh. If the upload succeeded and this last check times out, look up the exact version on npm and rerun only the `registry` job. Never repeat a successful upload.

## Maintainer checks

- `npm run test:package` runs a local `npm publish --dry-run --offline` against the same archive used for the installation test. It checks the public package name, the distribution channel, the file list and SHA-512 integrity. The CLI and the [Marketplace Action](https://github.com/marketplace/actions/n27-dependency-disk-audit) have independent version numbers.
- Keep the source version in the package, lockfile, issue form and badge in sync. Leave public downloads on the last verified version while developing.
- Run `npm test`, `npm run test:inspect`, `npm run test:package` and `npm run smoke`. On Windows, `npm run test:windows -- --archive` verifies a temporary ZIP. Only the explicit `--export` option writes verified packages to `dist`.
- Run **Preview release** manually on the intended commit for a rehearsal. It runs the CI matrix and the three packaging checks in parallel. The Inspect, npm and Windows artifacts are available for one day. Check both groups before tagging. A manual run cannot publish a release.
- Prepare a tag commit with a versioned changelog section and the new download examples in each language. Pin the verified Inspect byte count and digest in [the site metadata](https://github.com/9527SI/n27/blob/main/site/release.json) and add its row in a new checksum table above. The archive hashes come later because the archives include documentation. The site build requires a complete table before deployment.
- Pushing a matching `vX.Y.Z-alpha.N` tag runs verification again. Inspect must match the pinned size and digest. The publish job requires all platform tests and packaging checks to pass before it checks the four downloadable files and computes SHA-256 checksums. Only the publish job has write permission. It creates a GitHub prerelease for the existing tag. It does not upload packages to npm.
- After prerelease publication the workflow passes the version and SHA-256 digest of `SHA256SUMS` to the [download checks](https://github.com/9527SI/n27/blob/main/.github/workflows/downloads.yml). The checks fetch the public files on all three operating systems and exercise offline installation, including the store change guard. A failed public check requires investigation even if the release is already visible.
- Confirm the release page shows the expected digests. Complete the table and update the fallback version and digest in the download workflow before pushing the docs to the default branch. The site tests recompute the SHA-256 of each checksum file from its rows. You can also run `npm run test:downloads -- VERSION SHA256_OF_SHA256SUMS` locally.
- For a stable version, use the four verified artifacts from the manual rehearsal on the tagged commit. Upload them and the matching `SHA256SUMS` to a draft GitHub release. Verify the tag and all five digests before publishing it as a full release. This triggers [trusted npm publishing](https://github.com/9527SI/n27/blob/main/.github/workflows/npm.yml) for the same CLI archive on `latest`.
- Keep release credentials outside the repository. After publishing, compare the registry integrity to the archive SHA-512 digest and install the exact version in a fresh directory.
- Update [the npm pin](https://github.com/9527SI/n27/blob/main/site/npm.json) only after confirming the public package. Run `npm run test:registry` to download the exact version in an isolated home, match GitHub SHA-256 and npm SHA-512, and install by name. For stable versions it also checks that both upgraded skill launchers can scan read-only and [run the offline demo](agents.md#try-the-skill-without-a-project). The download workflow runs the same check on the default branch and manual runs. Tag builds can precede npm publication.
- Check the published files before announcing a release. Use a new version for any replacement build.

[Contributing](../CONTRIBUTING.md) · [Changelog](../CHANGELOG.md)
