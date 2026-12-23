# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [0.53.0](https://github.com/canonical/pragma-core/compare/v0.52.0...v0.53.0) (2026-12-23)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.52.0](https://github.com/canonical/pragma-core/compare/v0.51.0...v0.52.0) (2026-12-18)

### Bug Fixes

* **monorepo:** stops publishing source maps without their sources ([#343](https://github.com/canonical/pragma-core/issues/343)) ([4b078c2](https://github.com/canonical/pragma-core/commit/4b078c2319a6422e63453c9479ccd37e4d7d351b))


# [0.51.0](https://github.com/canonical/pragma-core/compare/v0.50.0...v0.51.0) (2026-12-06)

### Features

* **prism-cli,pragma-cli,ke-graphql:** adds serve and check to every distribution of the command line ([#317](https://github.com/canonical/pragma-core/issues/317)) ([99c44ae](https://github.com/canonical/pragma-core/commit/99c44ae6b39ca708cc3d529c34a782acf46c4e13))


# [0.50.0](https://github.com/canonical/pragma-core/compare/v0.49.0...v0.50.0) (2026-12-06)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.49.0](https://github.com/canonical/pragma-core/compare/v0.49.0-experimental.0...v0.49.0) (2026-12-05)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.49.0-experimental.0](https://github.com/canonical/pragma-core/compare/v0.48.0...v0.49.0-experimental.0) (2026-12-05)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.48.0](https://github.com/canonical/pragma-core/compare/v0.47.0...v0.48.0) (2026-12-02)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.47.0](https://github.com/canonical/pragma-core/compare/v0.46.0...v0.47.0) (2026-11-26)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.46.0](https://github.com/canonical/pragma-core/compare/v0.45.0...v0.46.0) (2026-11-14)

### Bug Fixes

* **deps:** bumps dependency graphql to v17.1.0 ([#145](https://github.com/canonical/pragma-core/issues/145)) ([b4610f4](https://github.com/canonical/pragma-core/commit/b4610f4155e8d707bcfac2bfbd45060c2f863f88))


# [0.45.0](https://github.com/canonical/pragma-core/compare/v0.44.0...v0.45.0) (2026-11-13)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.44.0](https://github.com/canonical/pragma-core/compare/v0.43.0...v0.44.0) (2026-10-23)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.43.0](https://github.com/canonical/pragma-core/compare/v0.43.0-experimental.1...v0.43.0) (2026-09-30)

**Note:** Version bump only for package @canonical/ke-graphql





# 0.43.0-experimental.0 (2026-09-29)

### Features

* **engine:** add ke and ke-graphql ([#7](https://github.com/canonical/pragma-core/issues/7)) ([be6ed77](https://github.com/canonical/pragma-core/commit/be6ed77966f1f1ca6f9418d4bc8c77797be99f24))


# [0.42.0](https://github.com/canonical/pragma/compare/v0.41.0...v0.42.0) (2026-09-28)

* chore(monorepo)!: move to TypeScript 7 (#1374) ([713d307](https://github.com/canonical/pragma/commit/713d3071d3980539a849ea95823736e8b343a1b1)), closes [#1374](https://github.com/canonical/pragma/issues/1374) [#lib](https://github.com/canonical/pragma/issues/lib) [#domains](https://github.com/canonical/pragma/issues/domains) [#i18n](https://github.com/canonical/pragma/issues/i18n) [#relay](https://github.com/canonical/pragma/issues/relay) [#styles](https://github.com/canonical/pragma/issues/styles)

### BREAKING CHANGES

* the shared TypeScript configs, storybook-config,
  vitest-config-react and styles-typography no longer accept TypeScript 5 as
  a peer, and the tsconfig presets no longer set or expect baseUrl.

  * chore(configs): keep TypeScript 5.9 and 6 in the typescript peer ranges

  The shared configs, the Storybook config, the Vitest React config and
  @canonical/typography now accept TypeScript ^5.9.3 || ^6.0.0 || ^7.0.0,
  so consumers still on 5.9 or 6 are not pushed off by this upgrade. The
  Svelte config keeps ^5.9.3 || ^6.0.0, because its consumers compile
  declarations with TypeScript 6.

  * chore(boilerplate-vite,summon-application): drop the tsconfig paths for # imports


# [0.41.0](https://github.com/canonical/pragma/compare/v0.40.0...v0.41.0) (2026-09-25)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.40.0](https://github.com/canonical/pragma/compare/v0.39.0...v0.40.0) (2026-09-20)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.39.0](https://github.com/canonical/pragma/compare/v0.38.0...v0.39.0) (2026-09-18)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.38.0](https://github.com/canonical/pragma/compare/v0.37.0...v0.38.0) (2026-09-16)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.37.0](https://github.com/canonical/pragma/compare/v0.36.0...v0.37.0) (2026-09-02)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.36.0](https://github.com/canonical/pragma/compare/v0.35.0...v0.36.0) (2026-08-29)


### Bug Fixes

* **pragma-cli:** make every setup row actionable, reversible and honestly reported ([#1044](https://github.com/canonical/pragma/issues/1044)) ([4e8d5ed](https://github.com/canonical/pragma/commit/4e8d5ede0bb36b66a682d2098f3db93ac57ed015))





# [0.35.0](https://github.com/canonical/pragma/compare/v0.34.0...v0.35.0) (2026-08-28)


### Bug Fixes

* **deps:** batch package dependency updates ([#963](https://github.com/canonical/pragma/issues/963)) ([923f482](https://github.com/canonical/pragma/commit/923f4825325ecd1afc93ec9bbeca7437a4a4569f)), closes [#958](https://github.com/canonical/pragma/issues/958) [#935](https://github.com/canonical/pragma/issues/935) [#919](https://github.com/canonical/pragma/issues/919) [#918](https://github.com/canonical/pragma/issues/918) [#894](https://github.com/canonical/pragma/issues/894)





# [0.34.0](https://github.com/canonical/pragma/compare/v0.33.0...v0.34.0) (2026-08-21)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.33.0](https://github.com/canonical/pragma/compare/v0.32.0...v0.33.0) (2026-07-24)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.32.0](https://github.com/canonical/pragma/compare/v0.31.0...v0.32.0) (2026-07-20)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.31.0](https://github.com/canonical/pragma/compare/v0.30.0...v0.31.0) (2026-07-17)


### Bug Fixes

* **deps:** bump stale ^0.29.0 peerDependencies to ^0.30.0 ([#799](https://github.com/canonical/pragma/issues/799)) ([0702733](https://github.com/canonical/pragma/commit/0702733c48bd7838658be95589483192b5593cbe))





# [0.30.0](https://github.com/canonical/pragma/compare/v0.29.1...v0.30.0) (2026-07-14)


### Bug Fixes

* **ke-graphql:** latent compiler correctness fixes (ancestor ordering + sh:in scoping) ([#683](https://github.com/canonical/pragma/issues/683)) ([17916b5](https://github.com/canonical/pragma/commit/17916b54fac3d5a634a8eff784549e8df6b0162d))
* **ke-graphql:** peer @canonical/ke range follows the stable release line ([#775](https://github.com/canonical/pragma/issues/775)) ([80de54e](https://github.com/canonical/pragma/commit/80de54eafa4711ac22d00bccdcf5adf602d1da53))





# [0.29.0](https://github.com/canonical/pragma/compare/v0.29.0-experimental.0...v0.29.0) (2026-07-03)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.29.0-experimental.0](https://github.com/canonical/pragma/compare/v0.28.0...v0.29.0-experimental.0) (2026-06-24)

**Note:** Version bump only for package @canonical/ke-graphql





# [0.28.0](https://github.com/canonical/pragma/compare/v0.27.1-experimental.0...v0.28.0) (2026-06-16)


### Features

* **ke-graphql:** /http subpath — fetch handler, GraphiQL, multipart incremental ([#672](https://github.com/canonical/pragma/issues/672)) ([2ebe4e2](https://github.com/canonical/pragma/commit/2ebe4e290da44356cedcd777fa21c3ce010de8ba))
* **ke-graphql:** compiler core + plugin (validate/wireRelay/compose, orchestration, tbox, schema plugin) ([#678](https://github.com/canonical/pragma/issues/678)) ([1b3db0b](https://github.com/canonical/pragma/commit/1b3db0bc87b24acb86c6dc7714a673a20a4fd099))
* **ke-graphql:** compiler emit pass (MappedIR → GraphQL type plans) ([#681](https://github.com/canonical/pragma/issues/681)) ([c17351d](https://github.com/canonical/pragma/commit/c17351d7c91786a500a34471dd990a19b2ae8015))
* **ke-graphql:** compiler extract + build passes (OWL → IR) ([#669](https://github.com/canonical/pragma/issues/669)) ([45e6453](https://github.com/canonical/pragma/commit/45e64531eecfdebbfe2e1b83d49ff1212a23bce9))
* **ke-graphql:** compiler map pass (OntologyIR → MappedIR) ([#680](https://github.com/canonical/pragma/issues/680)) ([026eeea](https://github.com/canonical/pragma/commit/026eeea18aff9284aec35999809e150b1ab4af5a))
* **ke-graphql:** demo dev server + benchmark script ([#673](https://github.com/canonical/pragma/issues/673)) ([152aaad](https://github.com/canonical/pragma/commit/152aaadcb37084d7c205bd2648ee99096d46d92a))
* **ke-graphql:** library foundation — scaffold, shared + hardening, docs ([#667](https://github.com/canonical/pragma/issues/667)) ([0b39168](https://github.com/canonical/pragma/commit/0b391688c7c10f149d4b74e274ed7cefc0de0260))
* **ke-graphql:** local + incremental execution ([#679](https://github.com/canonical/pragma/issues/679)) ([8e614d9](https://github.com/canonical/pragma/commit/8e614d9d47c96587075eb3233579f562908c91da))
* **ke-graphql:** resolution layer — dataloaders + resolver templates and connection helpers ([#668](https://github.com/canonical/pragma/issues/668)) ([f6c8acc](https://github.com/canonical/pragma/commit/f6c8acce7c370b42adb2470bc81ec31f36ee1c45))
