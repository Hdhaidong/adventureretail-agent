// scripts/make-license.ts — 卖方工具:生成插件授权 key(发给买方)。
// 用法:
//   npx jiti scripts/make-license.ts --product <产品名> --plan <档位> [--exp <ISO过期>] [--seats <n>] [--secret <验签密钥>]
// secret 缺省取 env LICENSE_SECRET;买方内核用同一 secret 验签(设 LICENSE_SECRET)。

import { signLicense, type LicensePayload } from '../durable/license-native.ts'

function main(): number {
  const argv = process.argv.slice(2)
  let product = ''
  let plan = ''
  let exp: string | undefined
  let seats: number | undefined
  let secret = process.env.LICENSE_SECRET ?? ''
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--product') product = argv[++i]!
    else if (argv[i] === '--plan') plan = argv[++i]!
    else if (argv[i] === '--exp') exp = argv[++i]!
    else if (argv[i] === '--seats') seats = Number(argv[++i])
    else if (argv[i] === '--secret') secret = argv[++i]!
  }
  if (!product || !plan || !secret) {
    console.error('用法:npx jiti scripts/make-license.ts --product <产品名> --plan <档位> [--exp <ISO>] [--seats <n>] [--secret <密钥>](secret 缺省取 env LICENSE_SECRET)')
    return 1
  }
  const payload: LicensePayload = { product, plan, ...(exp ? { exp } : {}), ...(seats ? { seats } : {}) }
  const key = signLicense(payload, secret)
  console.log('=== 授权 key(发给买方)===')
  console.log(key)
  console.log(`\n产品:${product} · 档位:${plan}${exp ? ` · 有效期至:${exp}` : ' · 永久'}${seats ? ` · 席位:${seats}` : ''}`)
  console.log('买方启用:内核设 LICENSE_SECRET(与你相同的验签密钥)后,调用 license.activate(key)')
  return 0
}

process.exit(main())
