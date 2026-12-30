# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.16.3](https://github.com/ReadySet1/ready-set/compare/v2.16.2...v2.16.3) (2026-12-30)


### Fixed

* **monitoring:** send a release with every error event ([a4135d3](https://github.com/ReadySet1/ready-set/commit/a4135d3a07ae376ca513af7f8720c6ac22435f60))
* **monitoring:** send a release with every error event ([16c1717](https://github.com/ReadySet1/ready-set/commit/16c17179addfbe3e4f396055ed550b8e53286a34))
* **order-status:** keep the "Order Not Found" card clear of the site header ([75b7fce](https://github.com/ReadySet1/ready-set/commit/75b7fcef7b61363ecaf063f232eb78238298cc7b))
* **order-status:** keep the "Order Not Found" card clear of the site header ([4e10937](https://github.com/ReadySet1/ready-set/commit/4e109379c5fd6fbee53edc657a442234674c6909))

## [2.16.2](https://github.com/ReadySet1/ready-set/compare/v2.16.1...v2.16.2) (2026-12-28)


### Fixed

* align the new-user page copy with the offered types and block submit when the role is unknown ([d4b25e3](https://github.com/ReadySet1/ready-set/commit/d4b25e3d94b555fd3f4147cf4f3cc69b0a664a9c))
* **cater-valley:** always verify the signature before relaying an order status ([eb9b158](https://github.com/ReadySet1/ready-set/commit/eb9b1582683d28ad915e9f86b12c4b9a7a3351e9))
* **file-uploads:** derive the upload target on the server and check who may attach to it ([22f55b2](https://github.com/ReadySet1/ready-set/commit/22f55b243615f88759071f55eda584e705d575eb))
* **file-uploads:** scope upload cleanup to the caller and validate its body ([b209b51](https://github.com/ReadySet1/ready-set/commit/b209b5183609ee70ee707d4e6f0a5f891c30375c))
* keep a distinct stored name and vendor fields when saving a user ([07b8a29](https://github.com/ReadySet1/ready-set/commit/07b8a29d63fb1b00c80c0488626b7ac1f3471669))
* keep stored names and counties when saving a user ([5cb4a9a](https://github.com/ReadySet1/ready-set/commit/5cb4a9a06c57fb2a64fa2604516597f2ed61f2ec))
* let admins save user edits again ([16cc21a](https://github.com/ReadySet1/ready-set/commit/16cc21a8154b0bfee7a6619d4f9c083b7bfed5ab))
* let admins save user edits again ([c0e2cd7](https://github.com/ReadySet1/ready-set/commit/c0e2cd709545b8c99e261162fb7da3b5b70ba06e))
* offer only the user types the signed-in role can create ([ec23d25](https://github.com/ReadySet1/ready-set/commit/ec23d25776a09525d4e9aaced94abc91fff0c904))
* offer only the user types the signed-in role can create ([ba30c98](https://github.com/ReadySet1/ready-set/commit/ba30c9876c77ffa982c9706fa69e6349afa0cd58))
* refuse removed callers and stale role writes in change-role ([848cbe7](https://github.com/ReadySet1/ready-set/commit/848cbe78068b3d6194ae73e2a9ba844a2458cca0))
* role dropdown follows the shared role rules ([3ad3aaa](https://github.com/ReadySet1/ready-set/commit/3ad3aaa245cd32d4915f96d901dc23ef2dae50f3))
* role dropdown follows the shared role rules ([29250f5](https://github.com/ReadySet1/ready-set/commit/29250f55378a77fa8c79bb058a33c6a51661e66a))
* tighten access rules on upload routes and the order status relay ([50d1551](https://github.com/ReadySet1/ready-set/commit/50d15514cdddc1c546aa76e4ac85b7a15dcd2ec2))
* **upload-errors:** require a signed-in caller and record server errors in-process ([d20e810](https://github.com/ReadySet1/ready-set/commit/d20e810f955be0097aee23ce745386537e64012c))

## [2.16.1](https://github.com/ReadySet1/ready-set/compare/v2.16.0...v2.16.1) (2026-12-22)


### Fixed

* **auth:** centralize role assignment rules for account routes ([68efd32](https://github.com/ReadySet1/ready-set/commit/68efd321eff7eded183e30128fec1a932f9bd004))
* **auth:** confirm the session with Supabase before signing out on expiry ([61f9f7a](https://github.com/ReadySet1/ready-set/commit/61f9f7a47809e4f95bc079330ac5c56c0793b864))
* **auth:** confirm the session with Supabase before signing out on expiry ([d5371c2](https://github.com/ReadySet1/ready-set/commit/d5371c25182ed5c055a65a93c18ac72632ea9c61))
* **deps:** override transitive packages with open security advisories ([0be3023](https://github.com/ReadySet1/ready-set/commit/0be3023f83ec89938bc600488eb2fb7e50007f9f))
* **deps:** override transitive packages with open security advisories ([1528a72](https://github.com/ReadySet1/ready-set/commit/1528a72995fe9de147f05d20d00719414e4f85b9))
* **driver:** keep only the record of a queued photo once it is synced ([643b58e](https://github.com/ReadySet1/ready-set/commit/643b58e803505b50f11fd87cc0de13af6e09ca81))
* **driver:** read the pending photos of the offline queue with a full scan ([b557703](https://github.com/ReadySet1/ready-set/commit/b55770354a348150a5d915ac52f61f30fd8b48ee))
* **driver:** read the pending photos of the offline queue with a full scan ([8eee951](https://github.com/ReadySet1/ready-set/commit/8eee951e2f577a376586dec0a21ce43e31678b7b))
* **tracking:** cast the driver id in the tracking test route insert ([96ac6e0](https://github.com/ReadySet1/ready-set/commit/96ac6e0dcf6ae5de25d050a07768a3871f2754f3))
* **tracking:** cast uuid parameters in raw tracking queries ([20ed406](https://github.com/ReadySet1/ready-set/commit/20ed4068bec7b840591b0559145abb008402e425))
* **tracking:** cast uuid parameters in raw tracking queries ([7b13e4b](https://github.com/ReadySet1/ready-set/commit/7b13e4bb9f4fed7beb93c95125153418dbb2c2d3))


### Security

* enforce role assignment rules in account routes ([25477a6](https://github.com/ReadySet1/ready-set/commit/25477a6efd1f032ad2743dbe11d72eaa26716636))
* remove the secret-based role promotion route ([4e60b21](https://github.com/ReadySet1/ready-set/commit/4e60b2148273bf7704fa7dca91bc4d47b9ce081e))


### Documentation

* add PARTNER_MANIFEST_ALLOWED_HOSTS to .env.example ([43988f4](https://github.com/ReadySet1/ready-set/commit/43988f4ba07de89cd57a19ab8e052b5b3d2985a0))
* add PARTNER_MANIFEST_ALLOWED_HOSTS to .env.example ([ee2da43](https://github.com/ReadySet1/ready-set/commit/ee2da4369b56d86a1c7d31d096c4e34935fe5a5a))

## [2.16.0](https://github.com/ReadySet1/ready-set/compare/v2.15.0...v2.16.0) (2026-12-21)


### Added

* **partners:** accept CaterCow pickup time, check-in, items and manifest (API v0.5) ([e8456db](https://github.com/ReadySet1/ready-set/commit/e8456dbdf5941b6aebc65a104d183a2551114c53))
* **partners:** accept CaterCow pickup time, check-in, items and manifest (API v0.5) ([9c4be61](https://github.com/ReadySet1/ready-set/commit/9c4be61d9a95c1d151d909ddb88bc8567e304a51))


### Fixed

* **auth:** resolve the user role through Prisma ([66c1970](https://github.com/ReadySet1/ready-set/commit/66c1970a1236260153487df3c106de766647ced6))
* **auth:** resolve the user role through Prisma ([65d0f42](https://github.com/ReadySet1/ready-set/commit/65d0f426aae28c4399270f983d30864734d52f67))
* **driver:** send the Bearer token when the offline photo queue syncs ([77be90a](https://github.com/ReadySet1/ready-set/commit/77be90a58dbd5cd3244d5e3ab19e6f94984a6347))
* **driver:** send the Bearer token when the offline photo queue syncs ([f612971](https://github.com/ReadySet1/ready-set/commit/f6129718d1fc9c0c560d9943b17cd234bec01925))
* **orders:** accept Bearer auth on the order GET ([ece9db7](https://github.com/ReadySet1/ready-set/commit/ece9db76afddf4437bdd5913c8998982ba03e5dd))
* **orders:** align caller checks on the stage photo and signature uploads ([9d29ad9](https://github.com/ReadySet1/ready-set/commit/9d29ad93ef996e9f3b1ea7d9c27c4bc6c7747dd7))
* **orders:** align caller checks on the stage photo and signature uploads ([e656f51](https://github.com/ReadySet1/ready-set/commit/e656f513e7571b51c1956b55ff9defa0267a5770))
* **orders:** align driver checks on the recipient and return routes ([78b7849](https://github.com/ReadySet1/ready-set/commit/78b7849d3ea0b9b9ff520e3c603ed1cd4e602079))
* **orders:** align driver checks on the recipient and return routes ([79053da](https://github.com/ReadySet1/ready-set/commit/79053daae78e98f20b48e4a4cd85dc3c651e7111))
* **orders:** align the pod GET token handling with the order GET ([40b38d2](https://github.com/ReadySet1/ready-set/commit/40b38d2bbff4261f44b7fff30ed2b26291b54391))
* **orders:** align the pod GET token handling with the order GET ([c843665](https://github.com/ReadySet1/ready-set/commit/c843665866b1c0c031ffe088b774946976aa5ebc))
* **orders:** answer 500 on order PATCH when the profile lookup fails ([418e08e](https://github.com/ReadySet1/ready-set/commit/418e08e186264ed6a8a527c479981d20d62336ed))
* **orders:** answer the same 404 on order PATCH ([43d36fc](https://github.com/ReadySet1/ready-set/commit/43d36fc5b0b65835551f32f3579974232030ab1c))
* **orders:** apply the order read rule to order files and PATCH ([72217cc](https://github.com/ReadySet1/ready-set/commit/72217cc0cf8ba3731f2fbeef4c5db051198bdc90))
* **orders:** apply the order read rule to the driver-location GET ([3b1b044](https://github.com/ReadySet1/ready-set/commit/3b1b0444b4847ce11c4bb26c9f806f4c12415f88))
* **orders:** apply the order read rule to the driver-location GET ([3f24b6e](https://github.com/ReadySet1/ready-set/commit/3f24b6e38d766a60c10eb04ae1e311e97e13c9d9))
* **orders:** apply the order read rule to the files GET ([9055cfb](https://github.com/ReadySet1/ready-set/commit/9055cfb87b9607896e1a45798b0a204e7f1c52e2))
* **orders:** ignore soft-deleted profiles in the order PATCH role lookup ([8ac595c](https://github.com/ReadySet1/ready-set/commit/8ac595ce251eb207a4812a667f83cbf0941e7158))
* **orders:** limit driver access to the latest dispatch on the driver-location GET ([c6ce5a5](https://github.com/ReadySet1/ready-set/commit/c6ce5a5a67e2c9759cca11337aa06a1468c42714))
* **orders:** require an active caller profile on POD read ([e0c2c7a](https://github.com/ReadySet1/ready-set/commit/e0c2c7aaabc7448268efbf40be9ce7f8a6136d77))
* **orders:** restrict order reads to staff, owner or assigned driver ([6cb73af](https://github.com/ReadySet1/ready-set/commit/6cb73af36e52d6790e09f2fedfb677b9f8152195))
* **orders:** restrict order reads to staff, owner or assigned driver ([8a6d1cf](https://github.com/ReadySet1/ready-set/commit/8a6d1cf3908b8a4a89c484a38176c9c17997fc60))
* **orders:** restrict POD reads to staff, owner or assigned driver ([d3e3fe6](https://github.com/ReadySet1/ready-set/commit/d3e3fe67b09e8adc402f1415898b958c748c40ae))
* **orders:** restrict POD reads to staff, owner or assigned driver ([0feaad0](https://github.com/ReadySet1/ready-set/commit/0feaad0e7befcba5b355dbac275b6aac98b4e9b4))
* require a staff role on admin order list, driver assignment and user file APIs ([2af21f0](https://github.com/ReadySet1/ready-set/commit/2af21f0af52742bfe2126a11e6063e49bc30c87d))
* staff role on admin order APIs and vite override ([0835ae2](https://github.com/ReadySet1/ready-set/commit/0835ae233bb25a16a29959a96327f1ddd69123be))
* stop session-timeout dialog from looping on logout at expiry ([26f99e6](https://github.com/ReadySet1/ready-set/commit/26f99e6f4f06fa3897ad1239e29d2afb7e131661))
* stop session-timeout dialog from looping on logout at expiry ([249ab6c](https://github.com/ReadySet1/ready-set/commit/249ab6cd10bf5fbb63eab299658d25df5d19b747))
* **tracking:** align caller checks on the delivery pod route ([c826e29](https://github.com/ReadySet1/ready-set/commit/c826e298f6b1409813178fb08d774f608b41a24e))
* **tracking:** align caller checks on the delivery pod route ([84e3e2b](https://github.com/ReadySet1/ready-set/commit/84e3e2b3b5597330bd8ecd49b52e7d5129fca041))


### Security

* **deps:** drop vulnerable tar by moving @sanity/export to 7.x ([b0bd030](https://github.com/ReadySet1/ready-set/commit/b0bd030474dfec5503204325576e4b51a6e77999))
* raise the sanity vite override to 8.3.7+ ([70f67c0](https://github.com/ReadySet1/ready-set/commit/70f67c0d25501c3b0dcd9c809928b8d487ab6c2d))


### Changed

* **file-uploads:** remove unused client call to update-entity ([2da06bb](https://github.com/ReadySet1/ready-set/commit/2da06bbea27ed50fe6b140cb108fbdd7bd4cbcf3))
* **file-uploads:** remove unused client call to update-entity ([c11ae7b](https://github.com/ReadySet1/ready-set/commit/c11ae7b8249da1cb6afef6f2c56c323d2a7f2eef))

## [2.15.0](https://github.com/ReadySet1/ready-set/compare/v2.14.0...v2.15.0) (2026-12-01)


### Added

* **job-applications:** ask drivers for second ID, catering bags and cart/dolly photos ([2c333f9](https://github.com/ReadySet1/ready-set/commit/2c333f93fd257a889670923916a397be09810f24))
* **job-applications:** require driver documents from verified uploads ([13cf7c7](https://github.com/ReadySet1/ready-set/commit/13cf7c774224238486865ee5601f60d063ec8470))


### Fixed

* **file-uploads:** keep the not-found response uniform for signed-in callers ([a95b724](https://github.com/ReadySet1/ready-set/commit/a95b72453f716b3b36a21c1df3eef3e918e326a0))
* **file-uploads:** match real temp upload paths and keep delivery evidence staff-only ([2b2c9a5](https://github.com/ReadySet1/ready-set/commit/2b2c9a5f9e8b94b09ada6961646c66d2a39f3eec))
* **file-uploads:** require authorization to delete files ([7c6f972](https://github.com/ReadySet1/ready-set/commit/7c6f9729bbe53bcc28e5c7fafbcf3e2219f7767c))
* **file-uploads:** require authorization to delete files ([15bfc86](https://github.com/ReadySet1/ready-set/commit/15bfc862e193810ee966603a81ec659059d82f39))
* **job-applications:** drop HIPAA upload and Optional label from Food Handler ([9fb3509](https://github.com/ReadySet1/ready-set/commit/9fb3509e207bacc8f7707531da200b3b0484415c))
* **job-applications:** drop HIPAA upload and Optional label from Food Handler. ([da9cb62](https://github.com/ReadySet1/ready-set/commit/da9cb62d65ff32972a52b932fa2ba3dd7ce1e021))
* **job-applications:** move optional driver documents to the end of the apply form ([4889920](https://github.com/ReadySet1/ready-set/commit/48899205ee9410ed8dc1cb83ca7fbd065b91ca1f))
* **job-applications:** move optional driver documents to the end of the apply form ([5960b83](https://github.com/ReadySet1/ready-set/commit/5960b8384010834c0201fccddea5d55743e59276))
* **job-applications:** raise application upload limit to 20 per session ([e09ed86](https://github.com/ReadySet1/ready-set/commit/e09ed86443e793fc2a8d3c8f4a98b7abe26e3b3f))
* **monitoring:** drop chunk-load errors from email link scanners ([22a6e93](https://github.com/ReadySet1/ready-set/commit/22a6e9300a72374859b8c03b3bf16ec8ed5cc059))
* **monitoring:** drop chunk-load errors from email link scanners ([13d5c2d](https://github.com/ReadySet1/ready-set/commit/13d5c2d1d4ac8f68daae4b7bb62ec3d64adb68e1))
* pin blog list dates to UTC to stop React hydration error 418 ([0543ef2](https://github.com/ReadySet1/ready-set/commit/0543ef24da60c1784f624af278b727cd9027eb46))
* pin blog list dates to UTC to stop React hydration error 418 ([fc3c86a](https://github.com/ReadySet1/ready-set/commit/fc3c86afa3a5a0ba369507f95428e17ce5cba150))


### Changed

* **file-uploads:** remove unused update-entity route ([dfc2364](https://github.com/ReadySet1/ready-set/commit/dfc23641c0f93ad14450d73526cdf5dc0cf4b74b))
* **file-uploads:** remove unused update-entity route ([b6bb1c1](https://github.com/ReadySet1/ready-set/commit/b6bb1c15532df9d71d2297cd8563c0a18a6fccf7))
* **orders:** link temporary uploads directly from order actions ([b09ff90](https://github.com/ReadySet1/ready-set/commit/b09ff9003e121653d216bd7e32c62a803be0616e))
* **orders:** link temporary uploads directly from order actions ([1988ee1](https://github.com/ReadySet1/ready-set/commit/1988ee1a53dd9d229afabcb6d5d038926352203d))
* **orders:** report an unexpected temporary id to Sentry ([7bcc9f2](https://github.com/ReadySet1/ready-set/commit/7bcc9f210a2641930425fc9edbd361e78ba5c741))

## [2.14.0](https://github.com/ReadySet1/ready-set/compare/v2.13.0...v2.14.0) (2026-11-20)


### Added

* **job-applications:** stop requiring registration and driver/equipment photos ([f1da765](https://github.com/ReadySet1/ready-set/commit/f1da765440e291e17cb760351f9550db36b153ee))


### Fixed

* archive data in real batches so the nightly job stops timing out ([ceca092](https://github.com/ReadySet1/ready-set/commit/ceca092d15643d02923a1e5d3d7780402d2f959a))
* **deps:** patch node-forge, fast-xml-parser and esbuild advisories ([928bb6d](https://github.com/ReadySet1/ready-set/commit/928bb6d6a24ad82a4cddeb3baea3aee3c25d0182))
* **deps:** raise glob to 14.0.2 for alerts 325 and 327 ([d30e19a](https://github.com/ReadySet1/ready-set/commit/d30e19a9db71f4a17009ea6654ecafb2f0d32ca8))
* **job-applications:** clean up the admin application email ([8de7e19](https://github.com/ReadySet1/ready-set/commit/8de7e19e3e395af446f1d48b1273a6f8e473483e))
* **job-applications:** omit file path columns from the admin email ([858b53d](https://github.com/ReadySet1/ready-set/commit/858b53d993864f3323a19eababec3738d541c8d2))
* **job-applications:** refine admin email document labels ([9bad16e](https://github.com/ReadySet1/ready-set/commit/9bad16ed8d9ef27b61e0a308ec50024c33cf27a5))
* **job-applications:** use document labels for admin email links ([b25c4bb](https://github.com/ReadySet1/ready-set/commit/b25c4bbd63e9e02535797fd77838bafb27400775))
* point the admin user profile sign-in button at /sign-in ([64206ed](https://github.com/ReadySet1/ready-set/commit/64206edbe80ba138cab4b55202a3b9f07ca02f1e))
* point the admin user profile sign-in button at /sign-in ([44d70d6](https://github.com/ReadySet1/ready-set/commit/44d70d65c7a87928ccf5595935ba6628b60abdd6))
* read archived row count from the archive statement result ([2005e6c](https://github.com/ReadySet1/ready-set/commit/2005e6c5795bc6acd96097bfc152d87224484330))


### Changed

* **job-applications:** centralize document config and admin labels ([e857172](https://github.com/ReadySet1/ready-set/commit/e85717254c35f40282c8d957e4b3de62ca0a12fe))

## [2.13.0](https://github.com/ReadySet1/ready-set/compare/v2.12.0...v2.13.0) (2026-11-13)


### Added

* **orders:** vendor & client self-service order editing ([bb52495](https://github.com/ReadySet1/ready-set/commit/bb5249557b08def47c850840d129a59147a89559))
* parse drives master sheet rows and add master sheet id setting ([6e44090](https://github.com/ReadySet1/ready-set/commit/6e44090c3709f0a5552e7cac624f5121c8148956))
* parse drives master sheet rows and add master sheet id setting ([ff5953e](https://github.com/ReadySet1/ready-set/commit/ff5953eac0f43097467ca13642cc64b0e589d50b))


### Fixed

* **auth:** reject control characters in the native-launch next path ([b5133bb](https://github.com/ReadySet1/ready-set/commit/b5133bb969e6a00fabc0938982c17db92e95d5a8))
* **auth:** route post-sign-in through /native-launch inside the iOS wrapper ([845783c](https://github.com/ReadySet1/ready-set/commit/845783cdf8594584529c815688de4e0696c9a148))
* **auth:** route post-sign-in through /native-launch inside the iOS wrapper ([4e7fbc8](https://github.com/ReadySet1/ready-set/commit/4e7fbc82046d9c946667e54b693ff193179c2560))
* drop the on-demand brokerage and order number inputs ([b6895e6](https://github.com/ReadySet1/ready-set/commit/b6895e6acaf4b0380c89742fc360d00709e7e9d0))
* harden master sheet parser against cancel spellings, sheet errors and duplicate headers ([cf417eb](https://github.com/ReadySet1/ready-set/commit/cf417eb02c960612c8683304efe358ce06ac2478))
* **orders:** show customer order times in the pickup address timezone ([260f585](https://github.com/ReadySet1/ready-set/commit/260f5851e62cbde05023f78d60d75efe7e637f6b))
* **orders:** show order times in the pickup address timezone outside admin ([92bf51a](https://github.com/ReadySet1/ready-set/commit/92bf51ab1aa49b2f2c57d0fe43c08a8af8c5ac1d))
* **orders:** show order times in the pickup address timezone outside admin ([55da6a3](https://github.com/ReadySet1/ready-set/commit/55da6a3037f24515276d312ec9cf21534dc8c8b8))
* read on-demand order times in the pickup address zone ([3c94217](https://github.com/ReadySet1/ready-set/commit/3c942171af44b20e9e5d7dfa8ebd0b2ac6bc83e7))
* send the on-demand form in the shape POST /api/orders accepts ([74d818d](https://github.com/ReadySet1/ready-set/commit/74d818d320ca5e64000d657fce0fe24cce0ba227))
* **tracking:** move the batch point limit out of the route module ([78d68e3](https://github.com/ReadySet1/ready-set/commit/78d68e3d2ea055a1659bd53ad53aa814d52f5cc7))
* **tracking:** move the batch point limit out of the route module ([314ff37](https://github.com/ReadySet1/ready-set/commit/314ff37862e9fdd7ec51891c725730e93a3b864f))
* unblock the /on-demand form and trim the client profile in GET /api/orders ([8e74a6e](https://github.com/ReadySet1/ready-set/commit/8e74a6eb0afe31adf04d0742299b5ce55e923bbc))


### Security

* authenticate /api/orders with withAuth ([bcbf3a6](https://github.com/ReadySet1/ready-set/commit/bcbf3a65617310783d13dc97325d335971ba6ff8))
* stop embedding the full client profile in GET /api/orders ([269ee61](https://github.com/ReadySet1/ready-set/commit/269ee61abd8d9e393373111324080c5ccc1e99e4))

## [2.12.0](https://github.com/ReadySet1/ready-set/compare/v2.11.1...v2.12.0) (2026-11-10)


### Added

* **orders:** show pickup time zone next to create-form time pickers ([efeeda8](https://github.com/ReadySet1/ready-set/commit/efeeda8b71f8a8d75cd3954a39b06e64056021c5))
* **partners:** durable partner webhook retry queue and cron worker ([8ead1b3](https://github.com/ReadySet1/ready-set/commit/8ead1b38697249f0be5b63e16645567eee98ed68))


### Fixed

* **admin:** make tasks board fit desktop and mobile ([419db1b](https://github.com/ReadySet1/ready-set/commit/419db1ba8221de3098536de3d1a9a93a4ce6e966))
* **driver:** fall back to the stop address for the Track-card Navigate button ([7ca8cd7](https://github.com/ReadySet1/ready-set/commit/7ca8cd7af825293d4804cd6c7e614ecd2e31ad67))
* **driver:** fall back to the stop address for the Track-card Navigate button ([ac5ab8c](https://github.com/ReadySet1/ready-set/commit/ac5ab8c5f9c41c403baff60dcd6bf1908b5fbc47))
* **driver:** Navigate on the Track tab targets the pickup until picked up ([d81861b](https://github.com/ReadySet1/ready-set/commit/d81861b712f100c43e3a3799b6cdd25012a0e8bf))
* **driver:** Navigate on the Track tab targets the pickup until picked up ([8dee90a](https://github.com/ReadySet1/ready-set/commit/8dee90ae471913d1e2a3dbd94b68dbe3e53ad42f))
* **driver:** size and order the map trail on the server clock ([f55358a](https://github.com/ReadySet1/ready-set/commit/f55358a4e6c0ba6b5b780fc71a74c0038482e7a4))
* **driver:** size and order the map trail on the server clock ([a548129](https://github.com/ReadySet1/ready-set/commit/a5481291b4a1641767d8cce17ed5a5bfa9f64816))
* **driver:** stamp live trail fixes with the server's recorded_at rule ([25d407c](https://github.com/ReadySet1/ready-set/commit/25d407cc6973d8c3b468e54577829eb7fa916291))
* **forms:** stop overlay icon covering date/time values on iOS ([a6cf586](https://github.com/ReadySet1/ready-set/commit/a6cf58609da373ad9bf67b7fb0ff9c12a34b3f17))
* normalize address state to the USPS 2-letter code ([40cebd8](https://github.com/ReadySet1/ready-set/commit/40cebd8ded77cc68d3ba4343905c65830c5fbb98))
* normalize address state to the USPS 2-letter code ([9e0febb](https://github.com/ReadySet1/ready-set/commit/9e0febbd1724302e4a2fbbc6720637ad1cb81f2d))
* **orders:** derive order timezone from the pickup address ([18c5dca](https://github.com/ReadySet1/ready-set/commit/18c5dca7562e26a5a9b775002e0cc26cc766ba8d))
* **orders:** read customer-entered order times in the pickup address zone ([92c4d56](https://github.com/ReadySet1/ready-set/commit/92c4d56679a21a5dd06055ef4b9c5a1d99f14797))
* **orders:** read customer-entered order times in the pickup address zone ([49e5366](https://github.com/ReadySet1/ready-set/commit/49e536655fc8815de5afeaab3f6894ccf462f98f))
* **partners:** allow confirm and update after a driver is assigned ([0ed84ce](https://github.com/ReadySet1/ready-set/commit/0ed84cedd4d21d95bd0fca742accd33ee0428c0f))
* **partners:** allow confirm and update after a driver is assigned ([c57c250](https://github.com/ReadySet1/ready-set/commit/c57c25056c0795c34c9dad5942f2d6908944287e))
* **partners:** CaterCow go-live hardening (cancel webhooks, confirm lock, contract v0.4) ([781311b](https://github.com/ReadySet1/ready-set/commit/781311b84ba9b7e8d8d212789497e9e06e7531ea))
* **partners:** emit a lifecycle webhook only when the driver status changes ([cd3f6fd](https://github.com/ReadySet1/ready-set/commit/cd3f6fd0e7855bda10c8e30c0350b02f13dc2db1))
* **partners:** enforce the 256 KB body limit on bytes read and answer 415 ([6e09e4f](https://github.com/ReadySet1/ready-set/commit/6e09e4ffdf4a70308f1f9bd2c58908286ffac9de))
* **partners:** include details.existingOrderId on a duplicate draft 409 ([6d4f3ff](https://github.com/ReadySet1/ready-set/commit/6d4f3ff0617a8396f8eef8e6b42607bfec54c71b))
* **partners:** include the driver's position in the ON_THE_WAY webhook ([c75afac](https://github.com/ReadySet1/ready-set/commit/c75afac14ec48301d895638dfe9d5b02c253094a))
* **partners:** keep a dispatched order locked after return-to-dispatch ([f4a90a5](https://github.com/ReadySet1/ready-set/commit/f4a90a5382b778152b9c13264261183235ec8d68))
* **partners:** keep partner cancel blocked once a driver is assigned ([b981aed](https://github.com/ReadySet1/ready-set/commit/b981aed42643a7efd8a4477e3f65e0f38710c4fa))
* **partners:** lock partner edits on the partner's confirm, not on dispatch ([9037e1f](https://github.com/ReadySet1/ready-set/commit/9037e1fb49d5b49ceb9fd1b1129a8c1b667ab983))
* **partners:** rate-limit each partner at its own rateLimitPerMin ([9f2cb79](https://github.com/ReadySet1/ready-set/commit/9f2cb7985d76ffba7e0f87d825a0c1dc15e21c38))
* **partners:** send a CANCELLED webhook when a live partner order is deleted ([17e7f0e](https://github.com/ReadySet1/ready-set/commit/17e7f0e56b30b2afc1f74c3dde54862f332a8245))
* **partners:** send a CANCELLED webhook when an admin cancels a partner order ([d972374](https://github.com/ReadySet1/ready-set/commit/d9723743ebd20eb51ed375ae321dc636e32b9daa))
* **partners:** send partner webhooks after the response on confirm and status routes ([05bf078](https://github.com/ReadySet1/ready-set/commit/05bf078ac2773d805a3493c980ee0e63fd85b12f))
* **tracking:** 404 when POD update matches no delivery row ([e0a1911](https://github.com/ReadySet1/ready-set/commit/e0a191137196c5262b9de3480b738bb055afacba))
* **tracking:** 404 when POD update matches no delivery row ([d9b92df](https://github.com/ReadySet1/ready-set/commit/d9b92df2ed595011b3d8010fde770bcf2bd71946))
* **tracking:** dedupe resent GPS fixes regardless of device clock skew ([eb9fbce](https://github.com/ReadySet1/ready-set/commit/eb9fbce4b8d7f225c550a6a3c0ba4e085846ca4a))
* **tracking:** dedupe resent GPS fixes regardless of device clock skew ([f3effd4](https://github.com/ReadySet1/ready-set/commit/f3effd4e92ce51046e2722b82f91fb9eb95a84da))
* **tracking:** exclude soft-deleted deliveries from the POD route ([2e97d4b](https://github.com/ReadySet1/ready-set/commit/2e97d4bf70594df6cd585c18fb699c67ce0343d9))
* **tracking:** exclude soft-deleted deliveries from the POD route ([17ad1a9](https://github.com/ReadySet1/ready-set/commit/17ad1a91a1740fba661d6805cd0a6e11b8acb3c9))
* **tracking:** exclude soft-deleted drivers from deliveries routes ([c6b791a](https://github.com/ReadySet1/ready-set/commit/c6b791a21605d1afe32dada68f812fd6520a6f37))
* **tracking:** exclude soft-deleted drivers from deliveries routes ([ec7b90e](https://github.com/ReadySet1/ready-set/commit/ec7b90e78841d03cde80cc52896a63fa4593a1af))
* **tracking:** exclude soft-deleted drivers from ownership guards ([c011d57](https://github.com/ReadySet1/ready-set/commit/c011d57fdee3c659f916e75c4d0c78d3318af3c7))
* **tracking:** make single-point location writes idempotent ([7afb115](https://github.com/ReadySet1/ready-set/commit/7afb115eb59ac872b483aed973bb17b039719982))
* **tracking:** make single-point location writes idempotent ([237408b](https://github.com/ReadySet1/ready-set/commit/237408b97cf1ad47310e460320239dfc23cf7082))
* **tracking:** pick the status-history driver from the verified caller ([b79b6a8](https://github.com/ReadySet1/ready-set/commit/b79b6a86219e1c91455e36bca35730a257d147ef))
* **tracking:** recompute every closed shift a late GPS backlog spans ([67ab5f6](https://github.com/ReadySet1/ready-set/commit/67ab5f67b7e40634921f6e03f432c46040327487))
* **tracking:** recompute every closed shift a late GPS backlog spans ([4430e65](https://github.com/ReadySet1/ready-set/commit/4430e65d63db0fe0d6d997dd1ecb2a8661000643))
* **tracking:** recompute only closed shifts that hold a late GPS point ([298de98](https://github.com/ReadySet1/ready-set/commit/298de9807aecd78911cd2a788b21ee4a8eb6fb66))
* **tracking:** record the driver's position on status-history rows ([e35c023](https://github.com/ReadySet1/ready-set/commit/e35c023f7ca3ec00a4b71fae7a4236565bb8d4fe))
* **tracking:** record the driver's position on status-history rows ([9d5d271](https://github.com/ReadySet1/ready-set/commit/9d5d271b3d5d275f80dc0260261afc4c08f177d9))
* **tracking:** resolve driver deliveries through the drivers row ([c0ae879](https://github.com/ReadySet1/ready-set/commit/c0ae87904e391b8b5ab9a04a02823182219996d8))
* **tracking:** resolve driver deliveries through the drivers row ([2bdb36e](https://github.com/ReadySet1/ready-set/commit/2bdb36e4c6610ec890d1a84a0c1d92fce71ad551))


### Security

* allowlist POST /api/orders body fields ([90354e8](https://github.com/ReadySet1/ready-set/commit/90354e887d5caea2d2622434236ca92f927b03d8))
* patch high npm advisories (follow-redirects, vite, markdown-it, source-map-js, undici, node-forge, zod) ([30a9367](https://github.com/ReadySet1/ready-set/commit/30a9367a28ae1e7cd38cb4edfc1312f762bfb05a))
* stop drivers spoofing changedBy or assigning via catering status route ([bf1eb05](https://github.com/ReadySet1/ready-set/commit/bf1eb05d64dac39ad5f9d25e72717171a5e1715d))


### Documentation

* **catercow:** bump the partner API contract to v0.4 ([58d1d9b](https://github.com/ReadySet1/ready-set/commit/58d1d9bb11c3a084b51868537c045e7567634520))
* **specs:** record approved order timezone decisions ([4e93f2e](https://github.com/ReadySet1/ready-set/commit/4e93f2e7845a4584dd8246ab390882bd885c7ebc))

## [2.11.1](https://github.com/ReadySet1/ready-set/compare/v2.11.0...v2.11.1) (2026-10-27)


### Security

* patch Next.js RCE, Sentry tunnel bypass, DOMPurify bypass ([053ac9e](https://github.com/ReadySet1/ready-set/commit/053ac9ed089e3c9240a97eb2ec32a22188131d3d))

## [2.11.0](https://github.com/ReadySet1/ready-set/compare/v2.10.1...v2.11.0) (2026-10-22)


### Added

* **admin:** end a driver's shift from the tracking page ([a433890](https://github.com/ReadySet1/ready-set/commit/a433890e87eaa1c9ca70a22061b97aedaf3013cf))
* **admin:** end a driver's shift from the tracking page ([baaf38d](https://github.com/ReadySet1/ready-set/commit/baaf38debdac2a9eff3a03a1ea2d09bb6338f2ea))
* **admin:** show added/closed dates on tasks board cards ([881d912](https://github.com/ReadySet1/ready-set/commit/881d9126101455252d0840718ad37daa701f54e5))
* **admin:** show added/closed dates on tasks board cards ([a0b9bd1](https://github.com/ReadySet1/ready-set/commit/a0b9bd1e20298e58b299c98df30d5d2581f7eabd))
* **admin:** warn when leftover orders will block the next End Shift ([9145cf3](https://github.com/ReadySet1/ready-set/commit/9145cf3966b2e95b81309e303f964800bc871011))
* **calculator:** create new client configurations from Adjust Vendor Pricing ([12aaa52](https://github.com/ReadySet1/ready-set/commit/12aaa52ba155ae48526ace49900cf53ccf447c5c))
* **calculator:** create new client configurations from Adjust Vendor Pricing ([4e5e82c](https://github.com/ReadySet1/ready-set/commit/4e5e82c4183273cd22368b2ba75e6e4c9f42b50a))
* **counties:** add Fulton county and strict counties typing ([8d56f2a](https://github.com/ReadySet1/ready-set/commit/8d56f2aa071e67660c84b83734f5f18aa2566e83))
* **counties:** add Fulton county to CountiesSelection ([7abf6d7](https://github.com/ReadySet1/ready-set/commit/7abf6d733003154ae96b56728ead7e73e46e38b0))
* **driver:** follow the driver on the live map ([c066429](https://github.com/ReadySet1/ready-set/commit/c06642922dc926e9956754ca8c7d1190fc43a1af))
* **driver:** follow the driver on the live map ([94114ba](https://github.com/ReadySet1/ready-set/commit/94114bae8cbc779ec152fdaa761fcddbcb9d1c0d))
* **driver:** guide the driver to the next stop on the live map ([a311f15](https://github.com/ReadySet1/ready-set/commit/a311f15603a3211ecc0153e4dc322cee34abddce))
* **driver:** guide the driver to the next stop on the live map ([8e455f3](https://github.com/ReadySet1/ready-set/commit/8e455f3689f6fa59881e91379ff32425b23b0cdb))


### Fixed

* **auth:** stop AuthErrorBoundary treating ordinary crashes as auth errors ([8189b4a](https://github.com/ReadySet1/ready-set/commit/8189b4aca9fc9d0ad3cefe06409b0c99e84315df))
* **auth:** stop AuthErrorBoundary treating ordinary crashes as auth errors ([118709a](https://github.com/ReadySet1/ready-set/commit/118709af8c6d58804b61fe7dea20305634cc23a1))
* **calculator:** resolve the new-client template lazily ([eda6625](https://github.com/ReadySet1/ready-set/commit/eda6625ae2961882910cb1fa1e179e379c62e6e5))
* **client:** make the sign-up success modal closable on mobile ([a0c7e7e](https://github.com/ReadySet1/ready-set/commit/a0c7e7e84ceb18e4c81d89b94dd46946843f0c7f))
* **dashboard:** show activity feed dates in the app timezone ([8025b6c](https://github.com/ReadySet1/ready-set/commit/8025b6c85cc33b7e51a488b083e3b0a339bb9c6a))
* **dashboard:** show activity feed dates in the app timezone ([d330e01](https://github.com/ReadySet1/ready-set/commit/d330e01e33149b6de5284e18fb32df3dabc0b14d))
* driver shift hygiene (resume repair + test-drive reset) ([76df3aa](https://github.com/ReadySet1/ready-set/commit/76df3aa1244b14155942c204b9d5d6d610c6c47f))
* **driver:** count shift timers on the server clock, not the phone's ([9d5b7ce](https://github.com/ReadySet1/ready-set/commit/9d5b7ce84b412fa04805c1378a70414a361670c6))
* **driver:** count shift timers on the server clock, not the phone's ([c530b3c](https://github.com/ReadySet1/ready-set/commit/c530b3c046d46ab8c85e59ff939d7e1b5ed74dd8))
* **driver:** keep signature strokes visible in dark mode ([82a8eec](https://github.com/ReadySet1/ready-set/commit/82a8eecb3fb28445241ebe846a71d938ff5dc16b))
* **driver:** keep the on-shift card clear of the bottom nav on small phones ([be55784](https://github.com/ReadySet1/ready-set/commit/be55784d6704ea81f85ba2dd262b3430571a8d4e))
* **driver:** mobile round 1 driver findings (C11, C4, C6) ([579bbf0](https://github.com/ReadySet1/ready-set/commit/579bbf06754e50b83c0f2f815739f21ee5571bf1))
* **driver:** poll deliveries once for the driver home ([e86a949](https://github.com/ReadySet1/ready-set/commit/e86a949ba2db62af2b64303f24a8e33decda3c4f))
* **driver:** poll deliveries once for the driver home ([53f5846](https://github.com/ReadySet1/ready-set/commit/53f5846d4f9de8b78b91d4ef6e9f442bfd1e6cb5))
* **driver:** service worker passthrough, bounded Start shift, bottom-nav clearance ([88ad6c3](https://github.com/ReadySet1/ready-set/commit/88ad6c3f9476a3936a8aa5c825a9641119664322))
* **driver:** show the proof-of-delivery photo on completed deliveries ([71b085a](https://github.com/ReadySet1/ready-set/commit/71b085a293a967202c0a5c1b64f359be84765e27))
* **driver:** show the shift distance in feet/miles after ending a shift ([aa7af3b](https://github.com/ReadySet1/ready-set/commit/aa7af3bc9f01347a0bda696dd42acc23d4342802))
* **driver:** stop the service worker from answering requests it cannot serve ([2f18e99](https://github.com/ReadySet1/ready-set/commit/2f18e99a0d1c0f84bfe31186a6049be303be0beb))
* **driver:** stop the Start shift spinner from hanging forever ([8e2c717](https://github.com/ReadySet1/ready-set/commit/8e2c7179124f9e8ebffce48451bca55faefd8ee1))
* **emails:** point the delivery status tracking link at the order-status page ([17b18bf](https://github.com/ReadySet1/ready-set/commit/17b18bfcc668e9135520cf4c3da89709c64e55e4))
* **emails:** point the delivery status tracking link at the order-status page ([4aca765](https://github.com/ReadySet1/ready-set/commit/4aca7659ad1e04616e013e11caa57d92da5bb80e))
* let users correct a selected catering order address in place ([b0d5384](https://github.com/ReadySet1/ready-set/commit/b0d538448efbd4154c0050d74c5a1584f6e45baf))
* let users correct a selected catering order address in place ([a10030f](https://github.com/ReadySet1/ready-set/commit/a10030f95e2332732170888c034b21aed541de32))
* mobile round 1 client findings (F1 sign-up modal, F3 tracking page) ([d7e039f](https://github.com/ReadySet1/ready-set/commit/d7e039fe541e4a884c99f430ccb3ef74f8f1fefb))
* **orders:** accept Bearer auth on the order files route ([4196485](https://github.com/ReadySet1/ready-set/commit/419648557755deae710e30693a71c1470a54c353))
* **orders:** accept Bearer auth on the order files route ([a5c3d1f](https://github.com/ReadySet1/ready-set/commit/a5c3d1f172b0200151135f869c1816c1c21640ef))
* **orders:** show order header times in the app timezone ([ccc6f81](https://github.com/ReadySet1/ready-set/commit/ccc6f810caf62ba31a74361ffc5f87ed1cbd2095))
* **orders:** show order header times in the app timezone ([606d5d6](https://github.com/ReadySet1/ready-set/commit/606d5d690fa081eebd3028a807d42457c555efa2))
* **orders:** show order list dates in the app timezone ([c36738b](https://github.com/ReadySet1/ready-set/commit/c36738b4c2b9bc0f145d4ba8b743b6f2a3381718))
* **orders:** show order list dates in the app timezone ([a14d057](https://github.com/ReadySet1/ready-set/commit/a14d057b1658ab75a04ddb35f98d55e29017babe))
* **orders:** skip soft-deleted records in notifyOrderCreated lookups ([010be27](https://github.com/ReadySet1/ready-set/commit/010be27324cec4cba9317266ae881a2c60d5f50d))
* **orders:** skip soft-deleted records in notifyOrderCreated lookups ([61094d5](https://github.com/ReadySet1/ready-set/commit/61094d5125624bed371ffe474889e7247df1d3f4))
* **scripts:** retire superseded future-dated test seeds on reset ([f74fcfb](https://github.com/ReadySet1/ready-set/commit/f74fcfb54eead93c03657b30c2d93caab038d187))
* **tracking:** correct device clock skew on location points ([2be912c](https://github.com/ReadySet1/ready-set/commit/2be912c8e9e00644f60f868bb72b1205ee1e94d7))
* **tracking:** correct device clock skew on location points ([10009f7](https://github.com/ReadySet1/ready-set/commit/10009f7445b9a47672555eb0e620a07055a7ed11))
* **tracking:** keep the order tracking page inside a phone screen ([e048951](https://github.com/ReadySet1/ready-set/commit/e04895110bb5afddc1606be266046a9466f32ab0))
* **tracking:** repair drifted driver row when resuming an open shift ([38d6c95](https://github.com/ReadySet1/ready-set/commit/38d6c95f0e4b0e4aed292209e67b3232bb351526))
* **tracking:** send the GPS fix time as the location timestamp from the native path ([e6eb264](https://github.com/ReadySet1/ready-set/commit/e6eb26405b55cf1b828397833eeeb9f37c3f6e01))
* **tracking:** send the GPS fix time as the location timestamp from the native path ([d6fca15](https://github.com/ReadySet1/ready-set/commit/d6fca1511cf705f3d278ece944eb3e00e4498c79))
* **tracking:** stop billing phantom GPS teleports in shift mileage ([76c101a](https://github.com/ReadySet1/ready-set/commit/76c101a059162f5b96c3aca157be9fb86a29809b))
* **tracking:** stop billing phantom GPS teleports in shift mileage ([5f11663](https://github.com/ReadySet1/ready-set/commit/5f11663fd5830af26bbb5895439cffafb3c1c623))
* **tracking:** stop driver search crashing on drivers without an employee ID ([e5e5ef8](https://github.com/ReadySet1/ready-set/commit/e5e5ef898ad2f4b091addfb8fe3da30f00f4e0a8))
* **tracking:** stop driver search crashing on drivers without an employee ID ([b7fe2cc](https://github.com/ReadySet1/ready-set/commit/b7fe2cc75c97dcdc47acb176f5f9c0c82365f4f1))
* **tracking:** stop refusing a new shift on a stale current_shift_id pointer ([6bd4c73](https://github.com/ReadySet1/ready-set/commit/6bd4c7319b9774f690cb807196978fa5f008960a))
* **tracking:** stop refusing a new shift on a stale current_shift_id pointer ([ff65ab5](https://github.com/ReadySet1/ready-set/commit/ff65ab55ed4c346c50dd2df784a5c10383dfd0c0))


### Performance

* **driver:** abort superseded and unmounted deliveries polls ([5b594d3](https://github.com/ReadySet1/ready-set/commit/5b594d3a00dc2e9c169fde463c330f9f9d1c57ba))
* **driver:** abort superseded and unmounted deliveries polls ([dc9de3e](https://github.com/ReadySet1/ready-set/commit/dc9de3ebce90f8e4100e598e051f30c450f4d432))
* **driver:** keep last good deliveries on failed poll and abort feed fetch on unmount ([aa614b7](https://github.com/ReadySet1/ready-set/commit/aa614b7697290bb4c0ec2228d893926d5174428b))
* **driver:** keep last good deliveries on failed poll and abort feed fetch on unmount ([7e21efd](https://github.com/ReadySet1/ready-set/commit/7e21efd38e1d0c4c226aba36c692ad2d2310422d))


### Changed

* centralize the booking calendar URL ([46b2dd7](https://github.com/ReadySet1/ready-set/commit/46b2dd733487170dc90d2e4e24f8e2d7e686bac1))
* centralize the booking calendar URL ([88ec8a7](https://github.com/ReadySet1/ready-set/commit/88ec8a72ba652f458bc07514a4a50822b0eb1eaf))
* **types:** replace counties any with strict types ([b9db052](https://github.com/ReadySet1/ready-set/commit/b9db0529e16b11364f4139cbd8def66c4bb10dad))

## [2.10.1](https://github.com/ReadySet1/ready-set/compare/v2.10.0...v2.10.1) (2026-10-08)


### Fixed

* **driver:** stop asking for location on every run in the Android app ([e6082d2](https://github.com/ReadySet1/ready-set/commit/e6082d2c0246bf652dd301e1d0556034db5ef81d))
* **driver:** stop asking for location on every run in the Android app ([2771c09](https://github.com/ReadySet1/ready-set/commit/2771c090dbc4d846baa2e4e008a1a46ac480b29f))
* **orders:** edit order dialog showing wrong time due to timezone mismatch ([bfd314d](https://github.com/ReadySet1/ready-set/commit/bfd314de0cb23f7e37e3e25ee365fb6e105809c2))
* **users:** stop writing an audit row for a hard-deleted profile ([9dd167c](https://github.com/ReadySet1/ready-set/commit/9dd167c88827ccf3ef7c7ca7eadf0f37bbaf4dd0))
* **users:** stop writing an audit row for a hard-deleted profile ([84448f6](https://github.com/ReadySet1/ready-set/commit/84448f688f789825da8d792bd2c2f244f7d92609))

## [2.10.0](https://github.com/ReadySet1/ready-set/compare/v2.9.5...v2.10.0) (2026-10-07)


### Added

* **orders:** purge job hard-deletes orders past the retention window ([cf5d9e6](https://github.com/ReadySet1/ready-set/commit/cf5d9e6c7202a8d970119e84e9a83e85e39ee089))


### Fixed

* **db:** add deletedBy and deletionReason to order tables ([f300a55](https://github.com/ReadySet1/ready-set/commit/f300a55cef771ed939bd6c09b5544db586b3ef8b))
* **driver-summary:** refresh stale weeks, write the current week, fix status and hour math ([cb92ca9](https://github.com/ReadySet1/ready-set/commit/cb92ca92f0bfaffb0ba5b05f2f17b78077eee663))
* **driver-summary:** refresh stale weeks, write the current week, fix status and hour math ([d8ab3fb](https://github.com/ReadySet1/ready-set/commit/d8ab3fb9807c438fe5f542c5ca021587cde5e3e1))
* **orders:** keep an order's files on soft delete ([558b38a](https://github.com/ReadySet1/ready-set/commit/558b38a3d89cdb33e6b24cb5d1345c1e77e922cd))
* **orders:** route the admin table delete actions through the shared service ([3f6cdd9](https://github.com/ReadySet1/ready-set/commit/3f6cdd9bf0322353811dcb87af08a807f9660735))
* **orders:** say files are kept in the order header delete dialog ([69e6179](https://github.com/ReadySet1/ready-set/commit/69e617991c448add7118968ff6a181386d03d849))
* **orders:** soft-delete in bulk and report files left in storage ([1b3afab](https://github.com/ReadySet1/ready-set/commit/1b3afabe95409de29d958500ac140d7d442aa271))
* **orders:** soft-delete orders instead of erasing them (REA-342, REA-343) ([cee9f33](https://github.com/ReadySet1/ready-set/commit/cee9f33c46233ba17534bc5bf92c3da1401afa88))
* **orders:** soft-delete orders through a shared deletion service ([14df803](https://github.com/ReadySet1/ready-set/commit/14df803bc97d4ccff73daceeea03938c5784bc05))
* **orders:** treat soft-deleted orders as not found when assigning or reading status ([cfe3bdf](https://github.com/ReadySet1/ready-set/commit/cfe3bdf671be6a7b410052777405969921eff51a))
* **tracking:** keep the admin realtime channel alive across the StrictMode double mount ([be78f79](https://github.com/ReadySet1/ready-set/commit/be78f79fac33c4a829b4f200eacae53110e1e286))
* **tracking:** keep the admin realtime channel alive across the StrictMode double mount ([8167bf1](https://github.com/ReadySet1/ready-set/commit/8167bf198dc05dee8e538fd8043925e15acece5b))

## [2.9.5](https://github.com/ReadySet1/ready-set/compare/v2.9.4...v2.9.5) (2026-10-06)


### Fixed

* **admin:** live-update on-demand order details and the orders list on driver assignment ([9e40434](https://github.com/ReadySet1/ready-set/commit/9e4043486d96cb6d6ae96920c8523c1a42751da6))
* **admin:** live-update on-demand order details and the orders list on driver assignment ([97c9513](https://github.com/ReadySet1/ready-set/commit/97c95132aad407e573984e656260291432fa1691))
* **orders:** reload the catering order when a driver is assigned ([87a64c2](https://github.com/ReadySet1/ready-set/commit/87a64c2ec1c7f24af1f095e610519a5df04f0bf9))

## [2.9.4](https://github.com/ReadySet1/ready-set/compare/v2.9.3...v2.9.4) (2026-10-05)


### Fixed

* **admin:** show Edit Order on on-demand order details ([faca9e2](https://github.com/ReadySet1/ready-set/commit/faca9e27cf8d737074cb4b2962312384e04e7c12))
* **admin:** show Edit Order on on-demand order details ([1a01df2](https://github.com/ReadySet1/ready-set/commit/1a01df29f2f6928552f022dd31094eb84488ccad))
* **dispatch:** broadcast driver assignment to the admin dashboard ([c262bd6](https://github.com/ReadySet1/ready-set/commit/c262bd69bb080c4d0bb23b846a479ff6f50c3e9c))
* **dispatch:** broadcast driver assignment to the admin dashboard ([aa1bc83](https://github.com/ReadySet1/ready-set/commit/aa1bc837a8dd696e2ed001f4560fe731f7b19fff))
* **job-applications:** report admin email failures to monitoring ([20490e9](https://github.com/ReadySet1/ready-set/commit/20490e99b6bea1c4e17eef2c0a684127b06d3607))
* **job-applications:** report admin email failures to monitoring ([3c2ef51](https://github.com/ReadySet1/ready-set/commit/3c2ef51e4e5505c81283fddfec49e33836329e49))
* **mileage:** show the map fallback when WebGL is unavailable ([422ef23](https://github.com/ReadySet1/ready-set/commit/422ef23ad9c7f2b7056a69077d8f0030e6c18eae))
* **mileage:** show the map fallback when WebGL is unavailable ([c24b06d](https://github.com/ReadySet1/ready-set/commit/c24b06d6ada76ce4d239a9a16e8c9ee61ecd67ee))
* self-host Montserrat so builds never fetch Google Fonts ([4516a94](https://github.com/ReadySet1/ready-set/commit/4516a949543b5a5d0e173e13d36b668ec839c721))
* self-host Montserrat so builds never fetch Google Fonts ([7d57302](https://github.com/ReadySet1/ready-set/commit/7d5730220a28a366e0370744d56622d1ce21a85d))


### Security

* override @fastify/busboy to &gt;=3.2.1 (GHSA DoS fixes) ([0ff139c](https://github.com/ReadySet1/ready-set/commit/0ff139cc1ea33199172376248ba6f15613c004ec))

## [2.9.3](https://github.com/ReadySet1/ready-set/compare/v2.9.2...v2.9.3) (2026-10-02)


### Fixed

* **admin:** authorize admin pages and APIs from profiles.type ([811bc4c](https://github.com/ReadySet1/ready-set/commit/811bc4c3d244aeb8a533fc1aa5c50fd0f20af938))
* **orders:** keep headcount or total on catering edits; fix dialog number fields ([12ee1da](https://github.com/ReadySet1/ready-set/commit/12ee1da1e75e9e68e3294c1e06aa17832d27f5a7))

## [2.9.2](https://github.com/ReadySet1/ready-set/compare/v2.9.1...v2.9.2) (2026-10-02)


### Fixed

* **admin:** remove dead /signin, /signup and /help links from the admin footer ([7bfaf44](https://github.com/ReadySet1/ready-set/commit/7bfaf44e7d0bafedc9c3db9b8d28cc304b1b8813))
* **admin:** remove dead /signin, /signup and /help links from the admin footer ([aab901e](https://github.com/ReadySet1/ready-set/commit/aab901ee3241a32997d5058105b90a5bf5f21e99))
* **driver:** log out clears the server session and stays inside the iOS wrapper ([d732822](https://github.com/ReadySet1/ready-set/commit/d732822c7d48325396343b6299e97e7c342491b1))
* **driver:** log out clears the server session and stays inside the iOS wrapper ([149ffc4](https://github.com/ReadySet1/ready-set/commit/149ffc41d737181cc57625426497c46b454989fd))
* **health:** return 503 only when the database is unreachable ([ad025a2](https://github.com/ReadySet1/ready-set/commit/ad025a22d549801a9e21db2b751fb2eac5c97209))
* **health:** return 503 only when the database is unreachable ([a7a406f](https://github.com/ReadySet1/ready-set/commit/a7a406ff4c256bdaf8b9b3352ac847754f2830c4))
* **tracking:** inactive drivers cannot start a shift ([75bf59c](https://github.com/ReadySet1/ready-set/commit/75bf59c702d717b2dba0203924adb45b7dd34ffb))
* **tracking:** inactive drivers cannot start a shift ([eefe1ba](https://github.com/ReadySet1/ready-set/commit/eefe1bad19823eecb280f3a0aad271a5d2313cca))
* **tracking:** tell the driver when the server keeps rejecting their location ([35842c1](https://github.com/ReadySet1/ready-set/commit/35842c1e8f656cdb67561b8cab657d6dc97588c0))
* **tracking:** tell the driver when the server keeps rejecting their location ([9f67ee2](https://github.com/ReadySet1/ready-set/commit/9f67ee253b6d626cf198f0212a21c3e2b2915861))


### Security

* **admin:** require a staff caller in the admin create-order actions ([e4d2c50](https://github.com/ReadySet1/ready-set/commit/e4d2c50edaf42ff51470891d043f7f081c4323a0))
* bump transitive overrides for advisories published 09-18..09-30 ([856ecd5](https://github.com/ReadySet1/ready-set/commit/856ecd55aca2fa86bd6f57a769dd45e846285278))
* **catering:** only staff may create orders for another client ([64e540e](https://github.com/ReadySet1/ready-set/commit/64e540eea54c8709bbfdf11f9110978725cd42a1))
* harden role resolution and profile role writes ([0448b0a](https://github.com/ReadySet1/ready-set/commit/0448b0a2ed30d692d63ecb49afd436ca60a3123f))

## [2.9.1](https://github.com/ReadySet1/ready-set/compare/v2.9.0...v2.9.1) (2026-09-28)


### Fixed

* **job-applications:** harden the admin email builder after review ([4f3718c](https://github.com/ReadySet1/ready-set/commit/4f3718c4c49b05007cb4df40e31e739a9e4fc232))


### Security

* **file-uploads:** remove GET handler that signed any storage path ([13de574](https://github.com/ReadySet1/ready-set/commit/13de57423c6fafb01aa339255635cb310fa17b18))
* **job-applications:** escape applicant fields in the admin email ([6c64d4e](https://github.com/ReadySet1/ready-set/commit/6c64d4e26b62c24dcbd2a4849524497c08a96c47))
* **job-applications:** only attach files uploaded in the applicant's own session ([7eb6799](https://github.com/ReadySet1/ready-set/commit/7eb67992acffbb9818169e0833b00e6fe509826a))

## [2.9.0](https://github.com/ReadySet1/ready-set/compare/v2.8.0...v2.9.0) (2026-09-25)


### Added

* **catering:** redesign hero and about sections on /catering-deliveries ([824c70c](https://github.com/ReadySet1/ready-set/commit/824c70cf3a1e94d3bc1cc653704623e106f1f348))


### Fixed

* **admin:** add a working sidebar trigger on mobile ([c05ac29](https://github.com/ReadySet1/ready-set/commit/c05ac29c342d502859fe5f82b9203704c5f49131))
* **admin:** add a working sidebar trigger on mobile ([bd5b472](https://github.com/ReadySet1/ready-set/commit/bd5b4728042c75ac8d0b3caa23418072fbc48720))
* **auth:** build callback and confirm redirects on the site origin ([fa9edb1](https://github.com/ReadySet1/ready-set/commit/fa9edb158e8e0a44e369db31f145f583fc640451))
* **auth:** build callback and confirm redirects on the site origin ([61979f5](https://github.com/ReadySet1/ready-set/commit/61979f57d668d319fb6a4d7d7808f1e9b83a85a4))
* **email:** serve email images from Cloudinary instead of the site /images folder ([1ca2ef5](https://github.com/ReadySet1/ready-set/commit/1ca2ef5431591c902231adebd153b9e97adc323e))
* **email:** serve email images from Cloudinary instead of the site /images folder ([01034c6](https://github.com/ReadySet1/ready-set/commit/01034c65f68b22e19e1b5c7596a6f269fd7d165c))
* **forms:** return email action failures instead of throwing ([4c65422](https://github.com/ReadySet1/ready-set/commit/4c6542282b7e3b43aa2ac0a7b0c8cce38c0c7c67))
* **forms:** return email action failures instead of throwing ([fcf7e37](https://github.com/ReadySet1/ready-set/commit/fcf7e37897691c27c8ed0f128fd3a8eabda0ce12))
* **header:** size the mobile menu to the dynamic viewport ([3928d23](https://github.com/ReadySet1/ready-set/commit/3928d23372a01d84c7ead4164a72418c7a1ad343))
* **header:** size the mobile menu to the dynamic viewport ([b8c91f2](https://github.com/ReadySet1/ready-set/commit/b8c91f228359c7797b611c87a83c7e68f18eafe4))
* **job-applications:** deep-link the admin email to the list dialog ([e13a3b0](https://github.com/ReadySet1/ready-set/commit/e13a3b07b8eebc0d54c5b4d05d81107af39398f5))
* **job-applications:** deep-link the admin email to the list dialog ([5c5fc60](https://github.com/ReadySet1/ready-set/commit/5c5fc60a24061e706dcec9468960b8d667506a5c))
* **resources:** email Sanity guide downloads and report email failures ([25d1331](https://github.com/ReadySet1/ready-set/commit/25d1331705868a7147be01a4aa114ce92635fdc1))
* **resources:** email Sanity guide downloads and report email failures ([f30deea](https://github.com/ReadySet1/ready-set/commit/f30deea1c1b29857027a5431a00630188c77b3bb))

## [2.8.0](https://github.com/ReadySet1/ready-set/compare/v2.7.0...v2.8.0) (2026-09-23)


### Added

* add 'How Our Pricing Works' examples to delivery pricing page ([13f6508](https://github.com/ReadySet1/ready-set/commit/13f6508441a3358ae43edd8a3a977a215e433615))
* **admin:** add an Overdue tab to catering orders ([603d68c](https://github.com/ReadySet1/ready-set/commit/603d68ca9986b5042bf66a92ea7d556e778cb9c0))
* **driver:** show a notice when dispatch declines a return request ([8d7d5cd](https://github.com/ReadySet1/ready-set/commit/8d7d5cd7bf35cccff7cccc89cf9156337a6ae862))
* **driver:** show a notice when dispatch declines a return request ([12e4c61](https://github.com/ReadySet1/ready-set/commit/12e4c61dcf08b96c36c089cf7583df152dd47d3a))
* **orders:** record driver status transitions in order_status_history ([f377542](https://github.com/ReadySet1/ready-set/commit/f377542530f27cb49f7afafcfd6d173108cab577))
* **orders:** record driver status transitions in order_status_history ([0750f00](https://github.com/ReadySet1/ready-set/commit/0750f008d377f37d9655f9a5121e6236da562852))
* **pricing:** publish the $5 additional-stop charge ([f6cea35](https://github.com/ReadySet1/ready-set/commit/f6cea3584a2f16373a7b8f9717a4f3adb9a8729d))


### Fixed

* **admin:** overdue orders tab, real dashboard count, cancel timestamp ([9021806](https://github.com/ReadySet1/ready-set/commit/902180617128b20e2ce06ae0ae892e919346284e))
* **alerting:** measure memory against real limits and schedule once per process ([fd99b44](https://github.com/ReadySet1/ready-set/commit/fd99b4465da50c4971d0295daf85a22a395eddc5))
* **alerting:** measure memory against real limits and schedule once per process ([49d0e19](https://github.com/ReadySet1/ready-set/commit/49d0e19f9ffbd05f937dca29fc2afc1e87f59a5c))
* **alerting:** share the alert store per process and warn when memory limits are unknown ([a509f8c](https://github.com/ReadySet1/ready-set/commit/a509f8c887f1b168788c3de538699b517eb71973))
* **api:** exclude soft-deleted on-demand orders from the list endpoint ([7971283](https://github.com/ReadySet1/ready-set/commit/797128305cec1aaec602a46b14bc4dfb12c49d82))
* **dashboard:** count active orders from the server total ([000b335](https://github.com/ReadySet1/ready-set/commit/000b3359b2d5870381e2ab8413e3f4f1b375a18b))
* **driver:** defer mid-stroke pad resizes and floor replayed pen width ([54171bd](https://github.com/ReadySet1/ready-set/commit/54171bdd950c20faf46aa2d617e7b5c1438b1ef5))
* **driver:** ignore soft-deleted profiles on the return POST too ([c21c494](https://github.com/ReadySet1/ready-set/commit/c21c494d8a03d36c86f2c69df86c361d1af44cfb))
* **driver:** lossless signature resize and landscape fullscreen pad ([c4a45d8](https://github.com/ReadySet1/ready-set/commit/c4a45d85bbe59f461360bf4c6045824d3c6882d1))
* **driver:** lossless signature resize and landscape fullscreen pad ([f3d5725](https://github.com/ReadySet1/ready-set/commit/f3d57250ddc246886d1e56a5d08e98b9446ec639))
* **driver:** wrap long dispatch notes and ignore soft-deleted profiles ([f5fc3bc](https://github.com/ReadySet1/ready-set/commit/f5fc3bca6f595bf19456c0486553073585981b69))
* **errors:** recover from ChunkLoadError with the existing fallback ([84eeda8](https://github.com/ReadySet1/ready-set/commit/84eeda8360060bd4b9b9fb9b728154b873b79f38))
* **errors:** recover from ChunkLoadError, filter crawler noise, canonical host redirect ([8e639da](https://github.com/ReadySet1/ready-set/commit/8e639dab3b1e841c5a6446c093896f96844d3edc))
* **monitoring:** drop known crawler events before they reach GlitchTip ([9ef6d72](https://github.com/ReadySet1/ready-set/commit/9ef6d72affaaddf7141597ca8891f1acb462f9a9))
* **orders:** guard realtime hooks against overlapping connects and stale callbacks ([4215ae3](https://github.com/ReadySet1/ready-set/commit/4215ae370ee6bf839a2861d2764ff664d3ad8f8b))
* **orders:** keep on-demand lookup failures from failing catering PATCHes ([e769e92](https://github.com/ReadySet1/ready-set/commit/e769e92f458dd45aca1f0af1185597fc68290070))
* **orders:** stamp completeDateTime when an order is cancelled ([1f09ce1](https://github.com/ReadySet1/ready-set/commit/1f09ce18bff0bf7e879dd00d9c016bdc94604e2f))
* **orders:** stop realtime hooks reconnecting on every parent render ([d10b8e9](https://github.com/ReadySet1/ready-set/commit/d10b8e9cc65deae4de902419655f8ba45d67886c))
* **orders:** stop realtime hooks reconnecting on every parent render ([1150e93](https://github.com/ReadySet1/ready-set/commit/1150e93f4da1fcd33fb6b00a2ae9423b2b609407))
* **seo:** redirect www to the apex domain ([4c5f816](https://github.com/ReadySet1/ready-set/commit/4c5f8163d45e0a8c0c05d20f47c4b4c77b525f7d))
* **tracking:** align shifts list route with the driver_shifts schema ([6733556](https://github.com/ReadySet1/ready-set/commit/6733556e0b3a4bfa664dd42fad902ceccd8f5457))
* **tracking:** bound battery read and render real 0% battery ([7dfb7fe](https://github.com/ReadySet1/ready-set/commit/7dfb7fe4c9fc55d5c38a9e884eda711232764893))
* **tracking:** record battery level on GPS points ([a55818e](https://github.com/ReadySet1/ready-set/commit/a55818e4f28cba97c3ca5eff10d796eaefd6d021))
* **tracking:** record battery level on GPS points ([a3abd04](https://github.com/ReadySet1/ready-set/commit/a3abd04c45e1505f069aa21860c4c12885e4ef0b))
* **tracking:** use real driver_shifts columns in mileage recalculation job ([794b0c8](https://github.com/ReadySet1/ready-set/commit/794b0c8378e2aaedf3da94dad94053290ad08120))
* **tracking:** use real driver_shifts columns in mileage recalculation job ([d33d5fd](https://github.com/ReadySet1/ready-set/commit/d33d5fd8082d5341dceaa09684a32893a6121550))


### Performance

* **driver:** cut sequential database round trips in driver actions ([fbf6496](https://github.com/ReadySet1/ready-set/commit/fbf6496dbede3a87f70bf6d11a8dc383e24db72c))
* **driver:** cut sequential database round trips in driver actions ([5ba16a8](https://github.com/ReadySet1/ready-set/commit/5ba16a86125db6f2d30d69f33a6dcbf1c84f39f9))


### Security

* **deps:** bump csv-parse to 7.0.2 ([adc93ca](https://github.com/ReadySet1/ready-set/commit/adc93cac5bae9803cc035af2933e6eec2c78cfa2))


### Changed

* **calculator:** remove the dead PRICING_TIERS constant ([11a2280](https://github.com/ReadySet1/ready-set/commit/11a22808a840eb319f93406de3f3c070a78fa89f))
* **calculator:** remove the dead PRICING_TIERS constant ([f936e1f](https://github.com/ReadySet1/ready-set/commit/f936e1ff247486239edc5b23b2c3d04408441bf5))


### Documentation

* **claude:** release-please generates CHANGELOG sections from commits ([6efb355](https://github.com/ReadySet1/ready-set/commit/6efb35519d191d13764429b266fe741fe9348583))

## [2.7.0](https://github.com/ReadySet1/ready-set/compare/v2.6.0...v2.7.0) (2026-09-11)


### Added

* add Dallas, Fulton, Travis service areas to county dropdown ([26d644d](https://github.com/ReadySet1/ready-set/commit/26d644d88b9e6e1e40288f261e9813a6d707b77b))
* **orders:** admin email notification on every order created ([a734584](https://github.com/ReadySet1/ready-set/commit/a7345845a18284636ef1575c3892024cc6aa5704))


### Fixed

* **driver:** auto-resume web GPS tracking on any page while a shift is active ([9fb2049](https://github.com/ReadySet1/ready-set/commit/9fb204962a9f622045079ab3384e80e98084a310))
* **driver:** require an active shift before advancing a delivery ([55220ee](https://github.com/ReadySet1/ready-set/commit/55220eead99162e965d6a650d40981acc7a0ef0f))
* **driver:** treat a paused shift consistently in the delivery shift gate ([1450fb1](https://github.com/ReadySet1/ready-set/commit/1450fb1298c07298c83e9a867716a8534eff829c))
* **forms:** centralise site origin and surface silent email failures ([c98eba2](https://github.com/ReadySet1/ready-set/commit/c98eba21b3a1296aabb06cccb124a6813e26252f))
* **tracking:** make shift start idempotent and enforce one active shift per driver ([752318d](https://github.com/ReadySet1/ready-set/commit/752318d6d3410f92f9598098bbfe8da4912fa429))


### Security

* **api:** remove unauthenticated /api/download path traversal route ([8bd1ad6](https://github.com/ReadySet1/ready-set/commit/8bd1ad60c2242e731f5f23990581022648b8a858))
* **api:** require auth on dispatch, pricing, upload and admin routes ([8ded4e0](https://github.com/ReadySet1/ready-set/commit/8ded4e042c2722cfeed882f9f75a22ae7814bc12))
* **deps:** patch two critical Next.js advisories ([0f76cac](https://github.com/ReadySet1/ready-set/commit/0f76cac6d8e6dc9311e6493f9f95163f6f3d0b42))


### Documentation

* **deployment:** backup and restore runbook ([688241a](https://github.com/ReadySet1/ready-set/commit/688241a8ccbb5c2abc513b39a1d5d73ca0604fce))

## [2.6.0](https://github.com/ReadySet1/ready-set/compare/v2.5.0...v2.6.0) (2026-08-31)


### Added

* **api:** let drivers return an assigned delivery to dispatch ([68ff1d4](https://github.com/ReadySet1/ready-set/commit/68ff1d40e891c4067be5943b800c65f757957954)), closes [#508](https://github.com/ReadySet1/ready-set/issues/508)
* **driver:** require dispatch approval for driver-initiated returns ([a91f4ff](https://github.com/ReadySet1/ready-set/commit/a91f4ffb042ea0ce1304ab846e2e2ca68c688c0b))
* **driver:** require dispatch approval for driver-initiated returns ([c004895](https://github.com/ReadySet1/ready-set/commit/c0048957202dd818b7957a7ae9eb6611544ffbd5))
* **driver:** return a delivery to dispatch ([#508](https://github.com/ReadySet1/ready-set/issues/508) escape hatch) ([476f2d9](https://github.com/ReadySet1/ready-set/commit/476f2d9016c15aefa180424553365bbfecbbaf97))
* **driver:** return a delivery to dispatch from the driver app ([e2aaaea](https://github.com/ReadySet1/ready-set/commit/e2aaaeac3296bc057c1b39231648cbc5ff0ca89c)), closes [#508](https://github.com/ReadySet1/ready-set/issues/508)
* gate flowers and catering CTAs behind marketing flags ([3c5f726](https://github.com/ReadySet1/ready-set/commit/3c5f726301838338d927c65f9373d1e9c07d7e47))
* **orders:** notify the assigned driver by SMS and in-app when an order is cancelled ([b4ddc29](https://github.com/ReadySet1/ready-set/commit/b4ddc29bebe47aafbd805a40c973798bc36f496a))
* **orders:** notify the assigned driver by SMS and in-app when an order is cancelled ([9afb19d](https://github.com/ReadySet1/ready-set/commit/9afb19d626571040d0146aae5e43fe85e4687b8d))
* **partners:** add Donaji and Componere logos to delivery partners ([5982013](https://github.com/ReadySet1/ready-set/commit/59820139fd07d1d14bfaf49a904c835e8a16a198))
* **tracking:** add moving/stopped hysteresis helper ([792a9bf](https://github.com/ReadySet1/ready-set/commit/792a9bf3df52f36a0574aa6bc3f3573412c09b4e))
* **tracking:** draw driver trails and planned routes on the admin live map ([4705c4c](https://github.com/ReadySet1/ready-set/commit/4705c4ccedaf6c09f4104857c48684d1a042cbc0))
* **tracking:** driver trails, planned routes and order links on the admin live map ([38d418e](https://github.com/ReadySet1/ready-set/commit/38d418ecdbb8da0f310dedccec951108dbf5d235))


### Fixed

* **admin:** repoint the tracking Unassign button at the return endpoint ([fe5edbd](https://github.com/ReadySet1/ready-set/commit/fe5edbde8abf3dff754e11a77975a23048918452)), closes [#508](https://github.com/ReadySet1/ready-set/issues/508)
* **auth:** accept Bearer tokens on driver upload and shift endpoints ([5667a47](https://github.com/ReadySet1/ready-set/commit/5667a47803ac367fedc4c44dce7c8b544c7ea347))
* cancel cascade + end-shift guard names the blocking order (finding [#8](https://github.com/ReadySet1/ready-set/issues/8)) ([3997154](https://github.com/ReadySet1/ready-set/commit/399715441394093eb16530ee553cc86c77ffc781))
* **driver:** 8/18 drive-test polish — signature distortion, keyboard overlap, POD first tap ([5b1a0d7](https://github.com/ReadySet1/ready-set/commit/5b1a0d71e6a31d04154cde220d505af0ea7b26cb))
* **driver:** add /native-launch zero-redirect entry for the native wrapper ([51c7651](https://github.com/ReadySet1/ready-set/commit/51c76513a095b321e12cba3ac4e7ad259c4d30f0))
* **driver:** add /native-launch zero-redirect entry for the native wrapper ([1139331](https://github.com/ReadySet1/ready-set/commit/113933127ac55a8e945fb6f8e9f113167f7f2b9b))
* **driver:** close proof sheets as soon as the upload succeeds ([1ddcb9c](https://github.com/ReadySet1/ready-set/commit/1ddcb9c92f9c991a901baea72d31dc07255890e3))
* **driver:** draw the tracking-map route line in GPS fix order ([5f79c8c](https://github.com/ReadySet1/ready-set/commit/5f79c8caaa6dcb93c9f0ad6a3e17117536759f61))
* **driver:** field-QA batch from the 2026-08-12 walk — signature loss, route scribble, 429 storm, Bearer auth ([4cd50c0](https://github.com/ReadySet1/ready-set/commit/4cd50c09df4bcc6c058fa0a72f663c3deacb8178))
* **driver:** ignore cancelled orders in the end-shift guard and name the blocker ([491cd09](https://github.com/ReadySet1/ready-set/commit/491cd09fe69657ced69c275effc921ed32ca0e39))
* **driver:** keep confirm-pickup sheet clear of the iOS keyboard ([deb0928](https://github.com/ReadySet1/ready-set/commit/deb0928b589854828ba07126dbc4dc4fbd6101ea))
* **driver:** keep signature strokes when the pad is expanded or collapsed ([9b05ba8](https://github.com/ReadySet1/ready-set/commit/9b05ba8611e0c84cbfb47b73aee65cdf83de9909))
* **driver:** open the POD camera on the first Take Photo tap ([c878348](https://github.com/ReadySet1/ready-set/commit/c8783482aacb9f83c3266bce9331ee3dca3b2257))
* **driver:** preserve signature aspect ratio across pad resizes ([d05be8c](https://github.com/ReadySet1/ready-set/commit/d05be8cf3258988d74ec1fb8abc2fc418f9ae40c))
* **driver:** show a completed delivery's terminal step as done in the timeline ([0e798d1](https://github.com/ReadySet1/ready-set/commit/0e798d1e9b503ba2fd0c76391411006478f9437d))
* **health:** parallelize DB sub-checks and size thresholds for VPS latency ([e5d87ca](https://github.com/ReadySet1/ready-set/commit/e5d87cad842f0c1d9b78ac0a8036e2e58716c906))
* **health:** parallelize DB sub-checks and size thresholds for VPS latency ([19fabbf](https://github.com/ReadySet1/ready-set/commit/19fabbf66bd2952c14cb39e5e3262ff013a9cb6f))
* **orders:** cascade an admin cancel to dispatches and the deliveries mirror ([162220c](https://github.com/ReadySet1/ready-set/commit/162220c1172c7525e809b5cfaa15468faa01dd16))
* **orders:** require at least one of headcount or order total, remove "(Optional)" labels ([2e9cc94](https://github.com/ReadySet1/ready-set/commit/2e9cc94dac943f8e5f8288f866ba9a7666cac29c))
* **orders:** treat a return on a cancelled order as a no-op success ([8b3752f](https://github.com/ReadySet1/ready-set/commit/8b3752fa24405c151c391ba2932998e4433a199a))
* **tracking:** admin overview updates live; accurate delivery and mileage counts ([5c85101](https://github.com/ReadySet1/ready-set/commit/5c851013c6b6f0f76b12e320880b75250c89b47f))
* **tracking:** keep the admin overview live from one merged driver state ([9ef6904](https://github.com/ReadySet1/ready-set/commit/9ef69048601a068a37cd2830fea4095f5b61f4dd))
* **tracking:** moving/stopped hysteresis for is_moving (finding [#5](https://github.com/ReadySet1/ready-set/issues/5)) ([2069273](https://github.com/ReadySet1/ready-set/commit/2069273ed22db595fb7c4a3da6396f1bbf47fd8b))
* **tracking:** scope active deliveries and report live shift miles in SSE feed ([2c4f6da](https://github.com/ReadySet1/ready-set/commit/2c4f6da6be3222443e3a974077d90c9b82900951))
* **tracking:** send the GPS fix time with location updates and throttle offline flushes ([fd45014](https://github.com/ReadySet1/ready-set/commit/fd45014a153b1ac2e61959ce7c9631ff2e1d8922))
* **tracking:** shift detail route reads the real driver_shifts schema and ends shifts via the guarded path ([9fe8bdc](https://github.com/ReadySet1/ready-set/commit/9fe8bdcee6b4e18d94656ea5dd3f7c7d641e1f7b))
* **tracking:** shift detail route reads the real driver_shifts schema and ends shifts via the guarded path ([f853675](https://github.com/ReadySet1/ready-set/commit/f8536759d8ffb4821a02f87ce5aa14b0aeb421d4))
* **tracking:** stop is_moving flicker at walking pace ([db55845](https://github.com/ReadySet1/ready-set/commit/db558452950809c514e766ee134082aaf7661886))
* **tracking:** stop stale never-started deliveries from blocking end of shift ([7e87a11](https://github.com/ReadySet1/ready-set/commit/7e87a11691fc6438d7f743242186c9a38b2ced43))
* **tracking:** stop stale never-started deliveries from blocking end of shift ([8e7cd4a](https://github.com/ReadySet1/ready-set/commit/8e7cd4a85b124287c0db93897c2d6c50f524ab97))

## [2.5.0](https://github.com/ReadySet1/ready-set/compare/v2.4.0...v2.5.0) (2026-08-06)


### Added

* **admin:** configurable driver-tracking settings + imperial geofence display ([962ea17](https://github.com/ReadySet1/ready-set/commit/962ea178a5ba5c6da78369d4c6224c10b1f38329))
* **admin:** make driver-tracking settings editable from the tracking dashboard ([a5c5a8b](https://github.com/ReadySet1/ready-set/commit/a5c5a8bfb851955bdb2bb99242590317cd43f532))
* **calculator:** complete Try Hungry vendor pricing — 9% band, email fallback, DB parity ([5beae88](https://github.com/ReadySet1/ready-set/commit/5beae88e934f75ff0ff2b74a2c7e0c16e001cd16))
* **driver:** pickup/drop-off map markers + arrival geofence ([ae3726f](https://github.com/ReadySet1/ready-set/commit/ae3726fc6875c375f88d398fa997acb84467f6f7))
* **driver:** pickup/drop-off map markers + arrival geofence ([ef1d827](https://github.com/ReadySet1/ready-set/commit/ef1d8277127c5bf77252a409cf46432c0f682136))


### Fixed

* **calculator:** review fixes — auth-email trust anchor, cent rounding, sentinel-guard pinning tests ([3a18e1b](https://github.com/ReadySet1/ready-set/commit/3a18e1ba43a62a4316a35fda241c7a4422870d6d))
* **deps:** patch critical audit vulnerabilities in websocket-driver and tar ([41710ba](https://github.com/ReadySet1/ready-set/commit/41710ba54589af2d3f8cad1adaf3c5284551baa7))
* **driver:** harden tracking settings from pre-landing + red-team review ([6711480](https://github.com/ReadySet1/ready-set/commit/671148009282c932316be37aae0de4c763181c67))
* **driver:** show the arrival-geofence distance in feet/miles, not meters ([38d0579](https://github.com/ReadySet1/ready-set/commit/38d0579df70831ff6f8266cc40248428e4e13648))
* **driver:** unblock pickup confirmation — storage path + optional signature with received-by name ([1d01913](https://github.com/ReadySet1/ready-set/commit/1d019135d2cdac452f2c5fa791f98d2aff85879f))
* **driver:** unblock pickup confirmation — storage path + optional signature with received-by name ([e360ffe](https://github.com/ReadySet1/ready-set/commit/e360ffedcf62d812b76d6c039a1d7168dc6c8489))
* **driver:** walk-test follow-ups — signature pad reliability + fullscreen, sign-in bounce, end-shift guard ([93e304a](https://github.com/ReadySet1/ready-set/commit/93e304ac47ddece0a960c783a824375185342467))
* **driver:** walk-test follow-ups — signature pad reliability + fullscreen, sign-in bounce, end-shift guard ([8fb58aa](https://github.com/ReadySet1/ready-set/commit/8fb58aa3175dd28981b976613f1d3281dbd5b6a2))
* remove redundant #vendor-hero URL fragment from CTA links ([16b1a1f](https://github.com/ReadySet1/ready-set/commit/16b1a1fa4db5912f2850a8c5b301cc0117734cea))


### Security

* bound all unbounded pnpm overrides and patch brace-expansion (phase 3) ([b2c8ca0](https://github.com/ReadySet1/ready-set/commit/b2c8ca0a1a6854c671c07ec3efafa39c52a00fb0))
* bump fast-uri override 4.1.1 -&gt; 4.1.2 (GHSA-7p8r-x3mc-p8w7) ([f5b5691](https://github.com/ReadySet1/ready-set/commit/f5b5691d59dbd4c7311b70a1671c2aab7cf910f2))
* lift brace-expansion to 5.0.8 — clears the last fixable audit highs ([0e7baff](https://github.com/ReadySet1/ready-set/commit/0e7baff292f5515446887cd3ff8403f7760eb01b))
* repair rotted pnpm overrides — audit highs 20 -&gt; 4, 0 critical ([9e48519](https://github.com/ReadySet1/ready-set/commit/9e485197048259a6c7c68a169b30e1d1c48424f9))


### Changed

* improve heading line spacing and break "Companies" to its own line ([fb6c63b](https://github.com/ReadySet1/ready-set/commit/fb6c63b9a2e78009482e48a6caadb39db05d14b5))
* improve ServedPartners logo sizing, copy, and mobile layout ([928827f](https://github.com/ReadySet1/ready-set/commit/928827fae55f35c4bc718e6c429e5f052b24417f))
* tasks board redesign per design handoff ([1d32125](https://github.com/ReadySet1/ready-set/commit/1d3212543d1ec5ef1b973a4794d9def10ba549d8))


### Documentation

* correct MILEAGE_* env supersession wording — env overrides are dead unconditionally ([442abe6](https://github.com/ReadySet1/ready-set/commit/442abe61337990de7b50867d4ff7eeebd3e246ce))
* document admin-configurable tracking settings in CLAUDE.md and ARCHITECTURE.md ([5cfacc2](https://github.com/ReadySet1/ready-set/commit/5cfacc23f2ffe7b0664e5c1d845359474b511b32))

## [2.4.0](https://github.com/ReadySet1/ready-set/compare/v2.3.0...v2.4.0) (2026-07-09)


### Added

* **admin:** staff can correct driver status (undo an accidental start) ([5d1440f](https://github.com/ReadySet1/ready-set/commit/5d1440f0a4238ac7d83b7fb4d2b12d1699909745))
* **admin:** staff can correct driver status, including undoing an accidental start ([c791a74](https://github.com/ReadySet1/ready-set/commit/c791a74ec1369db8fa48b9e02c7a948bf49bad3b))
* **driver:** native background-GPS bridge (shift lifecycle) ([d427685](https://github.com/ReadySet1/ready-set/commit/d427685f42b2cd1b1c5084a7941565adfffca84f))
* **driver:** wire native background-GPS bridge into shift lifecycle ([b0e1b02](https://github.com/ReadySet1/ready-set/commit/b0e1b02d889e5ede6467db2175fb35cc2ec363fa))
* **partners:** emit ASSIGNED lifecycle webhook on driver assignment ([933e79f](https://github.com/ReadySet1/ready-set/commit/933e79fcac220d6e256e5ad85fbeef27b6c73ffa))
* **partners:** emit ASSIGNED lifecycle webhook on driver assignment ([efe27cf](https://github.com/ReadySet1/ready-set/commit/efe27cf6dcbb8f07c29e3fa02782ed8a87262394))
* refresh Cloudinary partner logos and catering hero image ([715447b](https://github.com/ReadySet1/ready-set/commit/715447b1a22b4a40b9b31200814aa967f3b64d67))
* refresh Cloudinary partner logos and catering hero image ([8ee4f7b](https://github.com/ReadySet1/ready-set/commit/8ee4f7b033dcc9516cb27b3b6a9cee76f97efaa7))


### Fixed

* **driver:** enforce the pickup signature on every surface ([2de30da](https://github.com/ReadySet1/ready-set/commit/2de30dac8a5a6876f381487a5ec9162cbdf3995d))
* **driver:** enforce the pickup signature on every surface ([958882e](https://github.com/ReadySet1/ready-set/commit/958882eafa7c1709541437048641e58186f80c5e))
* **driver:** re-arm native background GPS when arming fails or the app relaunches mid-shift ([10ecab9](https://github.com/ReadySet1/ready-set/commit/10ecab9f390c56554551d9b63584cba014f340d5))
* **driver:** re-arm native background GPS when arming fails or the app relaunches mid-shift ([e684673](https://github.com/ReadySet1/ready-set/commit/e684673009beac6c3a723345a1e7fb5f3a7ee239))
* **driver:** reserve the iOS safe-area top inset in the native WebView ([ef857aa](https://github.com/ReadySet1/ready-set/commit/ef857aaea6aaa71a83f92451bbd3a005f77f4086))
* **driver:** reserve the iOS safe-area top inset in the native WebView ([1ddf372](https://github.com/ReadySet1/ready-set/commit/1ddf3724454f2673e8c8efda3a8d66860e784472))
* **driver:** walk-test UX batch — real route trail, POD title, nav feedback, delivery date filter ([246838a](https://github.com/ReadySet1/ready-set/commit/246838aca6f3a8ce061ba680daf03fb164a2cc76))
* **driver:** walk-test UX batch — route trail, POD title, nav feedback, date filter ([1eafe3e](https://github.com/ReadySet1/ready-set/commit/1eafe3e99a39f4135a8ae7cf5c34831cd9b24096))
* **orders:** defer all post-response work in the driver PATCH with after() ([9cdb1f1](https://github.com/ReadySet1/ready-set/commit/9cdb1f17687b2ffc3483d8d98eb7218f12a45e13))
* **orders:** defer broadcast + notifications with after() too (same Vercel drop) ([5134c1e](https://github.com/ReadySet1/ready-set/commit/5134c1ee674c5021fa85c4f3a3c4446eddd81db2))
* **partners:** defer CaterCow webhook emit with after() so Vercel keeps it alive ([08b47b5](https://github.com/ReadySet1/ready-set/commit/08b47b5af35b2775704927c26c4416ac6f069fb9))
* **partners:** emit CaterCow lifecycle webhooks from the driver order PATCH ([825cae3](https://github.com/ReadySet1/ready-set/commit/825cae348e8530253cf2cde783d1cca103e09509))
* **partners:** emit CaterCow lifecycle webhooks from the driver order PATCH ([3475031](https://github.com/ReadySet1/ready-set/commit/347503138fd4ce31a1e9ecf8be190286283c7a94))
* **tracking:** live-map pickup pin, driver name, mileage, offline state + dedupe catering timeline ([d8c2bd0](https://github.com/ReadySet1/ready-set/commit/d8c2bd0bb52d0c3d596a7bb703a059602667fd28))


### Changed

* centralize Cloudinary cache-bust version and validate version option ([110929c](https://github.com/ReadySet1/ready-set/commit/110929c0a951424a50de76160ce86fb4930aeba9))
* driver app v2 restyle — ink primary actions, calmer amber ([0fcc616](https://github.com/ReadySet1/ready-set/commit/0fcc616c9862ae89193a64623eca63ba0c6d5450))

## [2.3.0](https://github.com/ReadySet1/ready-set/compare/v2.2.1...v2.3.0) (2026-06-24)


### Added

* add CaterCow and FreshRoll partner logos ([ad9baef](https://github.com/ReadySet1/ready-set/commit/ad9baef40456344a161c863c256b10c65955c7f0))
* **calculator:** vendor delivery cost estimator with dashboard entry point ([2a9ac88](https://github.com/ReadySet1/ready-set/commit/2a9ac88d5e61235f891c2eeb3c3b07c6ebbd5a81))
* **driver:** clearer Navigate button + choose maps app (Waze/Google/Apple) ([7e9424c](https://github.com/ReadySet1/ready-set/commit/7e9424c8779a0eb16035b366ae572562f17dd810))
* **driver:** clearer Navigate button + choose maps app (Waze/Google/Apple) ([823ed42](https://github.com/ReadySet1/ready-set/commit/823ed42f1c709874c5aa15957411fffa39fa12cd))
* **driver:** require a vendor-staff signature at pickup ([66285a5](https://github.com/ReadySet1/ready-set/commit/66285a599e5e2ac55c40eac6424700875009eeba))
* **driver:** require a vendor-staff signature at pickup ([fc87310](https://github.com/ReadySet1/ready-set/commit/fc87310f59fa0eef36f6213380a55e0857021534))


### Fixed

* **auth:** redirect to /sign-in (not the 404 /auth/login) on session expiry ([f93597a](https://github.com/ReadySet1/ready-set/commit/f93597a56709f0c51c6b5829f9ad70178f249962))
* **auth:** redirect to /sign-in (not the 404 /auth/login) on session expiry ([c995445](https://github.com/ReadySet1/ready-set/commit/c995445046a9bea0b790c6649bbeca858ee7608b))
* **build:** raise Next build heap ceiling 4GB-&gt;6GB to stop Vercel OOM ([7dc190d](https://github.com/ReadySet1/ready-set/commit/7dc190d733f8f6d9d94ad251dc8b20c9dc394ac2))
* **build:** raise Next build heap ceiling 4GB→6GB to stop Vercel OOM ([f87373c](https://github.com/ReadySet1/ready-set/commit/f87373c388abe52b288040cb6c17a7c148f03b3d))
* **calculator:** resolve TS2352 on Prisma JSON→PricingTier cast ([0bed57f](https://github.com/ReadySet1/ready-set/commit/0bed57fd07c2a41efa48b095ff8591760ec58f18))
* **calculator:** review fixes — stale test, log sanitization, DRY constant ([d7c89ba](https://github.com/ReadySet1/ready-set/commit/d7c89ba8e47ffc84a0d2b10ad837b9ee46172c1c))
* driver-history authz + runnable driver e2e suite ([2e53178](https://github.com/ReadySet1/ready-set/commit/2e5317805fa3a0fa12b49f7f422d0865264095ac))
* **driver:** atomic order completion + remove dead tracking actions ([ebbffc2](https://github.com/ReadySet1/ready-set/commit/ebbffc23437cb35a521fbdcab09363caa880507c))
* **driver:** cast driver_id to ::uuid in driver_locations INSERT ([ed9b012](https://github.com/ReadySet1/ready-set/commit/ed9b0126f41201e98f31a6e1b3275bfbb06c5c7c))
* **driver:** cast driver_id to ::uuid in driver_locations INSERT (re-walk follow-up to [#451](https://github.com/ReadySet1/ready-set/issues/451)) ([55f7b2b](https://github.com/ReadySet1/ready-set/commit/55f7b2b69e925aa5c6da356f59663b534bac3a79))
* **driver:** cast uuid params in tracking locations route ([5a13e20](https://github.com/ReadySet1/ready-set/commit/5a13e20773aa80934bf201f3f682876358791489))
* **driver:** cast uuid params in tracking locations route (GPS writes were 500'ing) ([017bfff](https://github.com/ReadySet1/ready-set/commit/017bfffa1af2d95d409f8603dfc5f2acba037f33))
* **driver:** complete orders correctly + close status-PATCH IDOR ([5ec100c](https://github.com/ReadySet1/ready-set/commit/5ec100ce08df1e21d34f596591cbd00da60570bf))
* **driver:** correct CateringStatus enum casing in driver stats ([ce8a59b](https://github.com/ReadySet1/ready-set/commit/ce8a59be1a0fa5f126b85aa2df6ab81aa8674de7))
* **driver:** gate GPS sync on a ref so iOS Safari posts locations ([0e0bf45](https://github.com/ReadySet1/ready-set/commit/0e0bf45aa9e0cd6adfc7e257c4304f4feb30f54b))
* **driver:** gate GPS sync on a ref so iOS Safari posts locations ([2a4a01f](https://github.com/ReadySet1/ready-set/commit/2a4a01f8e8b576c79f2321eedd73f4891671f108))
* **driver:** harden foreground GPS persistence (wake lock + re-arm + flush) ([b39e9f2](https://github.com/ReadySet1/ready-set/commit/b39e9f26922db4b9ab0ed212b40d7e7dd4dc65c3))
* **driver:** harden foreground GPS persistence (wake lock + re-arm + flush) ([57cab14](https://github.com/ReadySet1/ready-set/commit/57cab14fc820374c5c643afabca1a32fdaac9c16))
* **driver:** Live-Tracking reads the orders feed (single source of truth) ([13b64f3](https://github.com/ReadySet1/ready-set/commit/13b64f3d8522cd4b8945e56f8776be0e9bb291f2))
* **driver:** make order completion atomic + sync mirror driver_id ([b19acdb](https://github.com/ReadySet1/ready-set/commit/b19acdb4632adbb3004744ba5a9efef6a0b54d5a))
* **driver:** persist GPS + run shift start/end/active via API routes ([859a195](https://github.com/ReadySet1/ready-set/commit/859a1959272e2ad18fc24ea5c99b6d70563ecdec))
* **driver:** resolve admin connecting hang, status-label and empty-state bugs ([b3f4808](https://github.com/ReadySet1/ready-set/commit/b3f48088fc30cd50c684cf99a3f5243b9c4272aa))
* **driver:** unblock proof-of-delivery and shift completion ([c1b8381](https://github.com/ReadySet1/ready-set/commit/c1b838146c9608b1dc172df2077f113289961b21))
* **driver:** unify tracking on the orders system + restore GPS/shift reliability ([1022a9a](https://github.com/ReadySet1/ready-set/commit/1022a9a74baadf74b67c640d985df1700a5d9585))
* **driver:** walk-test blockers — POD upload, end-shift guard, Connecting hang, labels & empty states ([37066f4](https://github.com/ReadySet1/ready-set/commit/37066f48cc73d73b0280d3a407c2b956b0ca5ff9))


### Security

* clear npm-audit HIGH vulnerabilities via pnpm overrides ([ede8985](https://github.com/ReadySet1/ready-set/commit/ede8985f5d59f3a05ac16658b536a00b5f8ba289))


### Changed

* **driver:** remove dead tracking Server Actions ([cc3c833](https://github.com/ReadySet1/ready-set/commit/cc3c833131f6d006e7102e57f8e21722f66103c0))


### Documentation

* mark driver-tracking follow-ups complete ([e989c53](https://github.com/ReadySet1/ready-set/commit/e989c533c1e9442754a5c67f59a5ec36a57874dd))
* track deferred driver-tracking follow-ups ([76303a9](https://github.com/ReadySet1/ready-set/commit/76303a98179ce8a2288ae6d441062e0f165d7157))

## [2.2.1](https://github.com/ReadySet1/ready-set/compare/v2.2.0...v2.2.1) (2026-06-12)


### Fixed

* accept profile_id linkage in driver ownership checks ([8670e76](https://github.com/ReadySet1/ready-set/commit/8670e76ea94d97d9edd12e5003cdcc981b7ff184))
* backfill and sync the drivers auth-link columns ([1c5da15](https://github.com/ReadySet1/ready-set/commit/1c5da154877c01e2721f36624604d4f4d33db561))
* driver "Access denied" — ownership via profile_id linkage + tracking authz hardening ([397ea96](https://github.com/ReadySet1/ready-set/commit/397ea96f176cb785f22e026a9af83bffc3b7c447))
* keep the POD sheet open on failed status update; de-dupe banner keys ([c028a50](https://github.com/ReadySet1/ready-set/commit/c028a50c4cab6069ab2e147241ad028d0de8fc06))
* surface delivery status-update failures in the driver tracking UI ([0435f37](https://github.com/ReadySet1/ready-set/commit/0435f3717b581802e6a3bf973a679392e9f062b1))


### Security

* harden tracking authz paths from pre-landing review findings ([23c1486](https://github.com/ReadySet1/ready-set/commit/23c14862ed9f6d6ec73fc8142f93a024a1726dec))
* require caller ownership in driver tracking server actions ([83e54db](https://github.com/ReadySet1/ready-set/commit/83e54db393331ef8ecd758c6ce59b39cf7b87fd8))
* validate delivery status server-side and make completion idempotent ([7058069](https://github.com/ReadySet1/ready-set/commit/7058069a312cdc172aa443d014de7cda93350971))


### Documentation

* changelog entry for the driver ownership/authz overhaul ([8d4ee73](https://github.com/ReadySet1/ready-set/commit/8d4ee73cdb527059ae62ef87c818492b329b885c))
* document the driver-ownership authz module and server-action auth convention ([420d36f](https://github.com/ReadySet1/ready-set/commit/420d36fb589653b5f0231fa28db9ce88e5a1e789))

## [2.2.0](https://github.com/ReadySet1/ready-set/compare/v2.1.0...v2.2.0) (2026-06-09)


### Added

* add admin technical changelog page ([787de4a](https://github.com/ReadySet1/ready-set/commit/787de4a73932525de06e1576cfea23b4405c4eff))
* add automated SMS reminders for driver deliveries ([42769ac](https://github.com/ReadySet1/ready-set/commit/42769ac0b1a79e05f20bfd24cbcb14f55ac21ad7))
* add commit-trailer changelog extractor + release-please wiring ([6631f37](https://github.com/ReadySet1/ready-set/commit/6631f3709fe186b18c4fbd10eb8a0eb8568daa73))
* add public changelog page and what's new badge ([20799b6](https://github.com/ReadySet1/ready-set/commit/20799b67294ea4917059edc8fbe3cd24d67da152))
* add v2 design token foundation (additive, no visual changes) ([d5414e0](https://github.com/ReadySet1/ready-set/commit/d5414e021515ffe1ff55d42309212eb62a4b21b3))
* add v2 design token foundation (PR-A, additive, no visual changes) ([9c53fc6](https://github.com/ReadySet1/ready-set/commit/9c53fc62d063c56b20eb71192fe4303b94e6d5d3))
* **apply:** require equipment photo for driver role ([b33a2f5](https://github.com/ReadySet1/ready-set/commit/b33a2f553f20f708ae611b7fa4089a1533672c46))
* **apply:** require equipment photo for driver role (client + server) ([17954c7](https://github.com/ReadySet1/ready-set/commit/17954c7a95d513a645a09355759010b4709391f7))
* driver app mobile-first redesign ([e0e5d98](https://github.com/ReadySet1/ready-set/commit/e0e5d9849c10a66d76f9d5ad2a4248f3fd83251a))
* driver app theme foundations (scoped tokens + tailwind) ([bea97cb](https://github.com/ReadySet1/ready-set/commit/bea97cba2892fcf12dcbb86fa3ae4a68511d0051))
* driver UI primitive kit ([44ed295](https://github.com/ReadySet1/ready-set/commit/44ed295e13fff2ac638c7239dce8702804753699))
* driver-native delivery detail view ([6710c9a](https://github.com/ReadySet1/ready-set/commit/6710c9a1f7187620712f5f5388ec74356c8e1ed7))
* dual changelog — public What's New page, admin technical changelog, localStorage badge, commit-trailer automation ([e2d0aa9](https://github.com/ReadySet1/ready-set/commit/e2d0aa9bb9ea99425fd5a7de80312636f609e40b))
* implement SEO improvements (P0–P3) ([8bdb97e](https://github.com/ReadySet1/ready-set/commit/8bdb97e9f649af1c627652565eb625b22b4d7bec))
* **lib:** add devOnlyGuard() helper ([bb90e50](https://github.com/ReadySet1/ready-set/commit/bb90e500ff9d8b8d49b72d5d5fe11080f1e999e5))
* outbound partner status webhooks + GET /orders/{id} (CaterCow integration) ([e3594cf](https://github.com/ReadySet1/ready-set/commit/e3594cf17d918ebb16629150629ae83f1dd3c517))
* outbound partner status webhooks + GET /orders/{id} for partner API ([50d7887](https://github.com/ReadySet1/ready-set/commit/50d788733deaa8fab6ed69772257df8bce7a40b1))
* redesign AddressSelector with RouteBuilder, MiniMap & geocoding ([837687b](https://github.com/ReadySet1/ready-set/commit/837687b6e54e469592816bc29377a6263dfc4314))
* redesign driver app screens (home, tracking, history, training) ([38906c7](https://github.com/ReadySet1/ready-set/commit/38906c7d0e12eb17245e98133c40cec21984b259))
* **security:** gate debug + test routes with devOnlyGuard + SUPER_ADMIN ([8b99c35](https://github.com/ReadySet1/ready-set/commit/8b99c357525f8367edc0d2c4a68c2acbd3827a11))
* SEO improvements — metadata, structured data, sitemap ([5831b5e](https://github.com/ReadySet1/ready-set/commit/5831b5e225039b1eb06b51c23708f40c22423e27))


### Fixed

* **auth:** bridge SSR cookie to browser supabase-js session (REA-DRT-07) ([649d15c](https://github.com/ReadySet1/ready-set/commit/649d15c4bb39c146dfa9af1b9cf15a2baf059f51))
* **auth:** catch fire-and-forget token refresh rejections ([06afb52](https://github.com/ReadySet1/ready-set/commit/06afb522086032ae44b4fd28c477dc5071253df2))
* **auth:** catch fire-and-forget token refresh rejections and force re-auth ([83051ce](https://github.com/ReadySet1/ready-set/commit/83051ce29d98e8d58c83782369fb13162e825599))
* **auth:** drop httpOnly from Supabase auth cookies so browser session bridges (REA-DRT-07) ([a463e3f](https://github.com/ReadySet1/ready-set/commit/a463e3f0dfdc63218258e2e5230ebcc428b9e454))
* **build:** inline app version via next.config env, not JSON import ([5c22902](https://github.com/ReadySet1/ready-set/commit/5c22902d7e4a82d55f5959ac1529d778e4077014))
* bundle Prisma query engine into standalone output (GHCR image) ([a963d07](https://github.com/ReadySet1/ready-set/commit/a963d07326a389c554bb6b27c2897a0e608cc6f0))
* bundle Prisma query engine into standalone output for the GHCR image ([8c65a41](https://github.com/ReadySet1/ready-set/commit/8c65a41990f0e236827763e78d8e40a545ba079f))
* don't flash a connection error on the SSE stream's planned 50s rotation ([8f385f1](https://github.com/ReadySet1/ready-set/commit/8f385f14c5c299eb523ce88d7989e54a9c4e20eb))
* driver route resilience — error boundary + graceful history fallback ([aa05d23](https://github.com/ReadySet1/ready-set/commit/aa05d23476b8f7e228d71850f31db775de7616eb))
* driver route resilience — error boundary + graceful history fallback ([0855f33](https://github.com/ReadySet1/ready-set/commit/0855f334dbc93970ddb0228c1c93d52fb9e742c6))
* escape `*/` in CSS comment that prematurely closed the comment block ([9ed7e36](https://github.com/ReadySet1/ready-set/commit/9ed7e36798beb7346fbc146bca3a977f74ea807f))
* harden JSON-LD and correct BlogPosting datePublished ([ed4dc17](https://github.com/ReadySet1/ready-set/commit/ed4dc1723816116e568327f700ed042e9a79555a))
* **health:** read version from package.json at build time ([3efe2f0](https://github.com/ReadySet1/ready-set/commit/3efe2f03667cfbec731bf63442b8be23fe27f94e))
* rate-limit driver location writes (abuse protection) ([d8e0814](https://github.com/ReadySet1/ready-set/commit/d8e0814891780f4f925cf041fd01af680a78499c))
* read package.json once at next.config.js load time and expose just the version string via the env block (next inlines env entries as build-time string literals). /api/health now reads process.env.APP_VERSION, which is the single string '2.1.0' baked in at build time — no JSON in the bundle. ([5c22902](https://github.com/ReadySet1/ready-set/commit/5c22902d7e4a82d55f5959ac1529d778e4077014))
* **realtime:** stop calling non-existent channel.off() (REA-367) ([3735ed8](https://github.com/ReadySet1/ready-set/commit/3735ed846632c5b2a1fd6b1b56260716af622f46))
* **realtime:** stop calling non-existent channel.off(); stable broadcast dispatcher (REA-367) ([7f6d82c](https://github.com/ReadySet1/ready-set/commit/7f6d82cbab2d2f24f6b1db747fd6f107e161f905))
* retry Supabase Realtime CHANNEL_ERROR with backoff, downgrade Sentry noise ([3a8e686](https://github.com/ReadySet1/ready-set/commit/3a8e686b516129b33fde26d8e6ad1db732b21129))
* route driver-tracking endpoints through the shared pooled Prisma client ([4d4ad94](https://github.com/ReadySet1/ready-set/commit/4d4ad94f730d7ecc671e7d5cbe13ddd1a7e539d2))
* route driver-tracking endpoints through the shared pooled Prisma client ([1904914](https://github.com/ReadySet1/ready-set/commit/1904914956eea2fecf61b3bc240e8146c9be9a14))
* silence Sentry tracking noise (NEXTJS-1F) + fix 3 stale test suites ([1d96e0b](https://github.com/ReadySet1/ready-set/commit/1d96e0b938efa505eaf03166d3cbcb066ac66d20))
* silence Supabase auth lock 'steal' AbortError noise in Sentry ([67cc490](https://github.com/ReadySet1/ready-set/commit/67cc490b9630f253468b685e2cb69c8690ee1703))
* silence Supabase auth lock "steal" AbortError noise in Sentry ([42e9486](https://github.com/ReadySet1/ready-set/commit/42e9486983f9dd512ead38c659b0a5fb849f2ec0))
* single-source the driver home deliveries count and list ([1e2b304](https://github.com/ReadySet1/ready-set/commit/1e2b30485135c3c4964007390dbfa6bcb2929b9f))
* single-source the driver home deliveries count and list ([e152263](https://github.com/ReadySet1/ready-set/commit/e15226345df4330f306b8ad8f465b64018cb8a2f))
* stop /api/tracking/live SSE from hitting Vercel runtime timeout ([514a3e3](https://github.com/ReadySet1/ready-set/commit/514a3e3bcf6ed3000edabbd560e287c089bc390f))
* stop /api/tracking/live SSE from hitting Vercel runtime timeout ([fefc81d](https://github.com/ReadySet1/ready-set/commit/fefc81d499b3bfe8e108a99ce2ec5d84af9aeff5))
* tag Sentry environment correctly so dev deploys stop reporting as production ([72eb586](https://github.com/ReadySet1/ready-set/commit/72eb586f847ae605654ec1d000346207815ce48b))


### Security

* harden driver tracking routes against IDOR + SQL injection (OWASP A01/A03) ([79ac13a](https://github.com/ReadySet1/ready-set/commit/79ac13a35ee839de3d6c6b957da873e32491fd90))


### Changed

* drop no-op CHANNEL_ERROR backoff delay, correct retry comment ([7ddd862](https://github.com/ReadySet1/ready-set/commit/7ddd862a8b838e30bd6e0610136ec883764e0879))
* refit Shadcn display atoms to v2 token system (batch 1b) ([9eef4d4](https://github.com/ReadySet1/ready-set/commit/9eef4d446120d92a2d4d1c2f88d54ab3ed71047f))
* refit Shadcn form atoms to v2 token system (batch 1a) ([167a28f](https://github.com/ReadySet1/ready-set/commit/167a28fd1769396ba39c4fa1cfc22bf495ea5b12))
* remove legacy driver components superseded by the redesign ([548e3c4](https://github.com/ReadySet1/ready-set/commit/548e3c45aa90fdbbfad67cb873684d685ead3b74))


### Documentation

* **claude:** add Versioning section covering release-please flow ([b866ffc](https://github.com/ReadySet1/ready-set/commit/b866ffc864a5af52040d71d86156f1be7952a59f))
* introduce ARCHITECTURE.md + REMEDIATION_PLAN.md, mark item [#4](https://github.com/ReadySet1/ready-set/issues/4) shipped ([19b1590](https://github.com/ReadySet1/ready-set/commit/19b15907ea8116e4e49e505241a95953e9e20e7f))

## [Unreleased]

### Fixed
- **Driver "Access denied" on own deliveries**: ownership checks now accept either auth-link column (`profile_id` or legacy `user_id`) via the new `src/lib/auth/driver-ownership.ts` module — drivers whose row only carries `profile_id` (most of them) no longer get 403s on every tracking write
- Driver tracking portal surfaces failed delivery status updates with an error toast instead of silently doing nothing; the proof-of-delivery sheet stays open on failure so the capture can be retried
- Error banners in the driver portal no longer mask each other (all active location/shift/delivery errors render, keyed by source)
- Backfill migration syncs the `drivers.user_id` / `profile_id` auth-link columns both ways (guarded by FK existence checks, idempotent)
- Stale orders PATCH test assertions left behind by the earlier IDOR-hardening pass

### Security
- Driver tracking server actions (`delivery-actions.ts`, `driver-actions.ts`) now authenticate the caller and enforce owner-or-admin on every read/write; `createDelivery` / `assignDeliveryToDriver` are admin-only
- `updateDeliveryStatus` validates the status value server-side (enum) and only increments the shift `delivery_count` on a genuine transition into COMPLETED (no replay inflation)
- `updateDriverLocation` checks ownership before recording the rate limit, so a non-owner can no longer burn a victim driver's ping budget
- Delivery ownership lookups filter soft-deleted rows; `GET /api/tracking/drivers` driver-scoping matches both auth-link columns

## [2.1.0] - 2026-05-13

Periodic dev → main sync ([PR #402](https://github.com/ReadySet1/ready-set/pull/402)). 89 commits / ~25 PRs since the previous release window. First versioned release after baseline rebase — anchors retroactively to merge commit `c3803ac9`.

### Added
- **Internal QA + Tasks Dashboards**: Admin-only pages at `/admin/qa-board` and `/admin/tasks-board` for cross-team visibility into testing state and meeting action items
  - QA Board: renders quarterly Jira/TestRail test case exports grouped by folder with pass/fail/blocked/in-progress/not-run counts and expandable step tables
  - Tasks Board: kanban view of meeting action items + promoted QA failures, with cross-link badges between the two boards via `relatedQa` field
  - Data flow: workspace generator scripts (`meetings/shared/build-tasks-board.mjs`, `docs/ready-set/qa/build-qa-board.mjs`) emit normalized JSON into `src/data/`; server components import statically at build time
  - Structured `<code>` rendering via `parseDescription()` helper — no `dangerouslySetInnerHTML`, no XSS surface
  - Auth reuses existing `/admin/*` middleware gate (`src/middleware/routeProtection.ts`)
  - Sidebar adds new "Internal" section with QA Board + Tasks Board entries

- **Multi-Stop Calculator Demo (REA-318)**: Auto-distance calculation feature
  - Geocode API endpoint for address-to-coordinates conversion
  - Auto-distance calculation between stops using Haversine formula
  - Removed unused xlsx package with security vulnerabilities

- **Order Tracking Driver/Vendor Flows (REA-xxx)**: Real-time driver location tracking
  - New `/api/orders/[order_number]/driver-location` endpoint for vendor/client order views
  - `useDriverRealtimeLocation` hook for single-driver location tracking
  - Vendor access to realtime driver locations channel
  - RLS policy implementations for user-scoped and admin-managed tables
  - Driver shift mileage columns migration

- **On-Demand Order Creation (REA-155)**: Admin and client-side on-demand order creation
  - New admin order creation page at `/admin/on-demand-orders/new`
  - New client order creation page at `/client/orders/new`
  - Zod validation schemas for on-demand order forms
  - File upload support with cleanup on navigation
  - Client search/selection with combobox interface

- **Dashboard Order Metrics (REA-157)**: Enhanced dashboard with complete order status visibility
  - Added pending and cancelled order counts to Client/Vendor dashboards
  - Updated dashboard grid layout from 3 to 5 metric cards
  - Consistent styling with existing metric cards

- **Catering Orders Filter Enhancement (REA-154)**: Improved search functionality
  - Added `clientAttention` field to search filters
  - Updated search to use AND/OR query structure for better precision
  - Added support for field-specific search (order_number, client_name, amount, date)

- **EzCater GraphQL API Integration**: New delivery API client for EzCater platform
  - GraphQL client with resilience patterns (circuit breaker, exponential backoff retry)
  - Type-safe mutations for courier assignment, tracking events, and image uploads
  - Comprehensive error handling with `EzCaterApiError` class
  - Environment variables: `EZCATER_API_TOKEN`, `EZCATER_API_URL`, `EZCATER_WEBHOOK_SECRET`
  - Full test coverage for client, operations, and error handling

- **User Audit History (REA-173)**: Comprehensive audit trail for user profile changes
  - New `UserAudit` model tracking all user modifications with before/after state
  - `UserAuditService` for creating and querying audit entries
  - `useAuditHistory` hook for fetching paginated audit logs
  - CSV export functionality for audit logs
  - Audit summary statistics per user
  - Sensitive field sanitization (excludes passwords, tokens, API keys)

- **Catering Landing Page**: New responsive catering services landing page
  - `FoodSetupCarousel` component with animated image showcase
  - `CateringFeatures` component highlighting service benefits
  - Responsive design with mobile-first approach
  - Integration with `ScheduleDialog` for booking consultations

- **FoodDelivery Component Tests**: Comprehensive test coverage
  - 24 tests for `CateringFeatures` component (100% coverage)
  - Tests for responsive design, accessibility, and motion animations
  - Mocking strategy documentation in `README.md`

- **Push Notification Enhancements (REA-124)**: Analytics tracking and multi-recipient support
  - New `NotificationAnalytics` model for tracking delivery, open, and click rates
  - New `NotificationDedup` model for distributed deduplication across instances
  - Added `lastRefreshedAt` and `refreshCount` fields to `ProfilePushToken`
  - Rate limiting to prevent duplicate notifications within 60 seconds

- **Mileage System Refactor (REA-125)**: Converted from kilometers to miles
  - New `total_distance_miles`, `gps_distance_miles`, `odometer_distance_miles` columns
  - Legacy `total_distance` (km) column preserved for backwards compatibility
  - Data migration converts existing km values to miles
  - Added proper indexes for mileage queries

- **Proof of Delivery Photo Capture (REA-126)**: Driver POD functionality
  - New `delivery-proofs` Supabase storage bucket (2MB max, JPEG/PNG/WebP)
  - `ProofOfDeliveryViewer` component with full-size modal and download
  - `ProofOfDeliveryCapture` component with client-side image compression
  - API routes for upload, fetch, and delete operations
  - Driver assignment verification for upload access

- **Testing Infrastructure (REA-176, REA-177)**: Comprehensive testing improvements in Phase 5A
  - Enhanced Jest setup with complete Supabase client mocking
  - Browser API polyfills for File, Blob, FormData, ReadableStream
  - Next.js navigation hooks mocking
  - React-Hot-Toast mocking
  - Improved test coverage for modal components
  - New visual regression tests with Playwright (`e2e/visual-regression.spec.ts`)

- **Brand Color System (REA-137)**: New amber color palette
  - Created `src/styles/brand-colors.ts` with comprehensive color definitions
  - Updated Tailwind configuration with new color tokens

- **Database**: New `delivery_configurations` table migration
  - Supports client-specific pricing tiers and mileage rates
  - Includes daily drive discounts and bridge toll settings
  - JSONB fields for flexible pricing configurations

- **Testing Documentation**:
  - `TESTING_PROGRESS.md` - Detailed testing improvement tracking
  - `TEST_FAILURE_REPORT.md` - Categorized failure analysis
  - `PROGRESS_REVIEW.md` - Executive summary and metrics

- **Vendor Dashboard Metrics (REA-159)**: Revenue calculation and growth tracking
  - Total Revenue card showing completed order revenue
  - 30-Day Growth card with percentage change indicator
  - Green/red coloring for positive/negative growth trends
  - Unified dashboard for both Client and Vendor users

### Changed
- **Orders Date Display (REA-158)**: Display delivery date instead of creation date
  - `CateringOrdersTable` now shows `arrivalDateTime` instead of `createdAt`
  - `CateringOrdersPage` updated for delivery date display
  - `UserOrdersTable` updated for delivery date display
- **Build Configuration**: ESLint disabled during Vercel builds
  - Prevents 45+ minute build timeouts
  - ESLint enforced in pre-commit hooks and CI pipeline instead
- **DeliveryPartners Component**: Partner logos now clickable with external links
  - Added "Partner With Us" CTA button with ScheduleDialog integration
  - Improved accessibility with aria-labels and proper link attributes
- **FoodSetupCarousel**: Background color changed from yellow (`bg-yellow-400`) to dark gray (`#343434`)
- **Apply Page (REA-190)**: Changed 'Amazing' text from orange gradient to black
- **Catering Services Modal**: Updated modal text and added comprehensive tests
- **Console Logging (REA-127)**: Converted console statements to Sentry error tracking
  - `src/lib/calculator/delivery-cost-calculator.ts` - Uses `captureMessage` for manual review logging
  - `src/app/api/job-applications/route.ts` - Cleaned up debug prefixes from error logs
  - `src/utils/supabase/storage.ts` - POD upload/delete error tracking
  - `src/app/api/orders/[order_number]/pod/route.ts` - POD API error tracking
  - `src/app/api/tracking/deliveries/[id]/pod/route.ts` - Tracking POD error tracking
  - `src/components/Driver/ProofOfDeliveryViewer.tsx` - Download error tracking
  - `src/services/notifications/push.ts` - Push notification error tracking

### Fixed
- **Toast Auto-Dismiss**: Removed duplicate Toaster component causing toasts not to auto-dismiss
  - Root cause: Two `<Toaster />` components rendering (one from `layout.tsx`, one from page)
  - Fix: Removed redundant Toaster from affected pages

- **User Files UUID Validation**: Fixed 500 error on invalid userId format
  - Added proper UUID format validation before database query
  - Returns 400 Bad Request for malformed user IDs

- **Change Role API Tests**: Fixed test suite to support transaction-based audit logging
  - Updated mocks to include `$transaction` and `UserAuditService`
  - All 25 tests now passing

- **TypeScript**: Improved type safety in `src/lib/auth.ts`
  - Added `OAuthMetadata` interface for OAuth user metadata
  - Replaced `any` types with proper Supabase error types (`AuthError`, `PostgrestError`)

### Removed
- **Promotional Banners (REA-193)**: Permanently removed promotional banner components and tests from all pages

### Security
- Fixed high-severity `qs` vulnerability (CVE-2025-15284) via pnpm override
  - `qs@<6.14.1` → `>=6.14.1` (prototype pollution in googleapis)
- Fixed high-severity `tar` vulnerabilities via pnpm override
  - `tar@<=7.5.3` → `>=7.5.4` (GHSA-8qq5-rm4j-mr97, GHSA-r6q2-hw4h-h46w in sanity)
- Fixed 5 high-severity npm vulnerabilities via pnpm overrides
  - `node-forge@<1.3.2` → `>=1.3.2` (ASN.1 vulnerabilities in firebase-admin)
  - `valibot@>=0.31.0 <1.2.0` → `>=1.2.0` (ReDoS in next-sanity)
  - `jws@<4.0.1` → `>=4.0.1` (HMAC signature verification in firebase-admin)
- Updated `next-sanity` from 11.5.5 to 11.6.10

## Test Status

**Current Pass Rate**: 80.8% (3372/4206 tests passing)
- Unit tests are informational in CI (not blocking)
- TypeScript and ESLint checks are blocking

**Note**: Test infrastructure improvements are ongoing. Many test failures are related to mock configuration issues being addressed in subsequent phases.
