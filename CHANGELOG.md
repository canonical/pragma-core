# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [0.53.0](https://github.com/canonical/pragma-core/compare/v0.52.0...v0.53.0) (2026-12-23)

### Bug Fixes

* **design-system:** aligns the Coda source mapping with the live document ([#278](https://github.com/canonical/pragma-core/issues/278)) ([556808b](https://github.com/canonical/pragma-core/commit/556808b7b74f48c3f5ffb7c6ab34be7e07bb45cb))
* **design-tokens,terrazzo-plugin-css,token-ontology:** declares --surface-color-text on every surface ([#335](https://github.com/canonical/pragma-core/issues/335)) ([a0a3a0b](https://github.com/canonical/pragma-core/commit/a0a3a0b7ebc8e39e998220dd720d8a40f4bca185))
* **design-tokens,terrazzo-plugin-css,token-ontology:** renders the small-caps letter case as all-small-caps ([#334](https://github.com/canonical/pragma-core/issues/334)) ([ed7222b](https://github.com/canonical/pragma-core/commit/ed7222b3860d3ac808091059d9a2f14cc91b5ed9))
* **pragma-cli:** stops doctor calling a branch pack unreleased when its commit is a release tag ([#255](https://github.com/canonical/pragma-core/issues/255)) ([467f8f2](https://github.com/canonical/pragma-core/commit/467f8f284c911d245c9c1dc453ae535cab812f7f))
* **prism-cli,harnesses:** names only installed editors in lsp headlines and scopes earned-global to VS Code ([#357](https://github.com/canonical/pragma-core/issues/357)) ([85967cf](https://github.com/canonical/pragma-core/commit/85967cfbe7e23fd0e8bb83043a043e1bbe7ad5f7))
* **prism-cli:** tells 'no harness detected' from 'no global location' in the MCP row ([#336](https://github.com/canonical/pragma-core/issues/336)) ([264ebd0](https://github.com/canonical/pragma-core/commit/264ebd010e8e7377276a27366ae2399a3cc2e898))
* **summon-package:** keeps Context collaboration and preview guidance in the generated README ([#352](https://github.com/canonical/pragma-core/issues/352)) ([61e21c0](https://github.com/canonical/pragma-core/commit/61e21c0e16851516f48373a5b9a77d18a21f05c0))

### Features

* **code-standards:** adds a standard for stable scrollbar gutters ([#349](https://github.com/canonical/pragma-core/issues/349)) ([16aa4ad](https://github.com/canonical/pragma-core/commit/16aa4ad3478b0bac5ecff21cefb01cd0bc874c13))
* **code-standards:** adds clauses for containers, focus and part exports ([#361](https://github.com/canonical/pragma-core/issues/361)) ([36c1c3e](https://github.com/canonical/pragma-core/commit/36c1c3e48255b58573cf75e4e730139f0dc96f35))
* **code-standards:** adds four application packaging standards ([#364](https://github.com/canonical/pragma-core/issues/364)) ([1433145](https://github.com/canonical/pragma-core/commit/1433145b583136c6765a6b310fd89db711eea8d9))
* **code-standards:** adds seven CSS standards about the cascade ([#58](https://github.com/canonical/pragma-core/issues/58)) ([29bbc8b](https://github.com/canonical/pragma-core/commit/29bbc8bb4fbafd3d9fabe6e357cadf596bafb64f))
* **code-standards:** harvests Wave 3 compactions and adds Svelte provider-agnostic navigation ([#362](https://github.com/canonical/pragma-core/issues/362)) ([2eeccad](https://github.com/canonical/pragma-core/commit/2eeccad0c75812399bcd9afeaa5560cc5cc8d4d9))
* **code-standards:** lands compacted Wave 2 standards (state_waits, function_verb, CSF3, ARIA, typed-arrays, scripting) ([#358](https://github.com/canonical/pragma-core/issues/358)) ([26b5ad5](https://github.com/canonical/pragma-core/commit/26b5ad5c5d3dcb5556d9943f69c5daabe8a25481))
* **code-standards:** settles subcomponent folders, exports, story nesting, and CSS naming ([#360](https://github.com/canonical/pragma-core/issues/360)) ([3a39235](https://github.com/canonical/pragma-core/commit/3a39235d479f170ef3143bc92413188b6b1978e6))
* **product-design,summon-package:** describes task graphs, the implementation card and the code snippet for desks on 0.53.0 ([#354](https://github.com/canonical/pragma-core/issues/354)) ([e52db58](https://github.com/canonical/pragma-core/commit/e52db582956d569336c3e1802c04418b4acbb9ba))
* **product-design:** adds release cycles and approval gates to the plan skill ([#367](https://github.com/canonical/pragma-core/issues/367)) ([cdbbd85](https://github.com/canonical/pragma-core/commit/cdbbd85d76fd9dcf1c3f0924c2f42cf1f087ffea))
* **product-design:** gives a rung under way a look of its own on the ladder's graph ([#342](https://github.com/canonical/pragma-core/issues/342)) ([063f719](https://github.com/canonical/pragma-core/commit/063f7191ee223e959280fe263f1264ce05723378))
* **product-design:** shows a readable lane table and a rulings table by example in the ladder skill ([#295](https://github.com/canonical/pragma-core/issues/295)) ([fa16b33](https://github.com/canonical/pragma-core/commit/fa16b338af29225acc932af6e2e11feaa9911042))
* **summon-package,summon-component,summon-application:** generates Storybook 11 projects ([#351](https://github.com/canonical/pragma-core/issues/351)) ([24044d3](https://github.com/canonical/pragma-core/commit/24044d33ea0dd1a16664f1f3bc5b5de5f7537ece))


# [0.52.0](https://github.com/canonical/pragma-core/compare/v0.51.0...v0.52.0) (2026-12-18)

### Bug Fixes

* **monorepo:** stops publishing source maps without their sources ([#343](https://github.com/canonical/pragma-core/issues/343)) ([4b078c2](https://github.com/canonical/pragma-core/commit/4b078c2319a6422e63453c9479ccd37e4d7d351b))
* **terrazzo-plugin-css,design-tokens:** declares the package entry Node resolves ([#268](https://github.com/canonical/pragma-core/issues/268)) ([de27ded](https://github.com/canonical/pragma-core/commit/de27ded9bc467e8e9ebbf7c4c22743ea2d744554))

### Features

* **product-design,summon-package:** gives every desk an SVG icon that shows its product or topic ([#340](https://github.com/canonical/pragma-core/issues/340)) ([7128d8a](https://github.com/canonical/pragma-core/commit/7128d8a059f99ed1d0f4b181fbc4865908be784a))
* **summon-application:** brings the Svelte application templates to pragma-web 0.51.0 ([#333](https://github.com/canonical/pragma-core/issues/333)) ([d9aa67f](https://github.com/canonical/pragma-core/commit/d9aa67f03c38c370d20f5f6b55d739c0e4715441))
* **summon-package,pragma-cli:** adds an opt-in component bundle to generated desks ([#348](https://github.com/canonical/pragma-core/issues/348)) ([1692f2a](https://github.com/canonical/pragma-core/commit/1692f2a0c2d14f153dcf847ce21f98254a8e9636))


# [0.51.0](https://github.com/canonical/pragma-core/compare/v0.50.0...v0.51.0) (2026-12-06)

### Bug Fixes

* **pragma-cli:** writes the bundled graph snapshot where the distribution reads it ([#322](https://github.com/canonical/pragma-core/issues/322)) ([36d834d](https://github.com/canonical/pragma-core/commit/36d834d991a611455319a518c14d6bdfeb45bb73))
* **pragma-cli:** writes the embedded pack where the CLI split moved it ([#323](https://github.com/canonical/pragma-core/issues/323)) ([3a4cbd3](https://github.com/canonical/pragma-core/commit/3a4cbd3539c639431d73e457238e1d4889bf196a))
* **terrazzo-lsp:** stops tracking the generated version.json ([#316](https://github.com/canonical/pragma-core/issues/316)) ([fd6e3a0](https://github.com/canonical/pragma-core/commit/fd6e3a02451f09887620eb4e9c1840925704d4cb))

### Features

* **catalogue-example:** adds an example product catalogue as a graph package ([#315](https://github.com/canonical/pragma-core/issues/315)) ([34fb08b](https://github.com/canonical/pragma-core/commit/34fb08befb4d549755545f1248ca2103cf9e15dd))
* **prism-cli,pragma-cli,ke-graphql:** adds serve and check to every distribution of the command line ([#317](https://github.com/canonical/pragma-core/issues/317)) ([99c44ae](https://github.com/canonical/pragma-core/commit/99c44ae6b39ca708cc3d529c34a782acf46c4e13))
* **summon-monorepo:** writes workflows on pragma-core's shared CI actions instead of copying them ([#321](https://github.com/canonical/pragma-core/issues/321)) ([0c6b02c](https://github.com/canonical/pragma-core/commit/0c6b02c15cf63c40f9b9bc67318b99e92ccaaef1))


# [0.50.0](https://github.com/canonical/pragma-core/compare/v0.49.0...v0.50.0) (2026-12-06)

### Bug Fixes

* **ci:** bumps the minor for a breaking change before 1.0.0 in pre-releases too ([#305](https://github.com/canonical/pragma-core/issues/305)) ([39c561b](https://github.com/canonical/pragma-core/commit/39c561ba400d6e222eee7939c2df679671d5b66f))
* **pragma-cli,harnesses:** resolves the VS Code setup review follow-ups ([#233](https://github.com/canonical/pragma-core/issues/233)) ([324582b](https://github.com/canonical/pragma-core/commit/324582b94f430f01dc8c720265d06d2cb162354c))
* **summon-application:** keeps spa-arm template comments accurate ([#232](https://github.com/canonical/pragma-core/issues/232)) ([479bf20](https://github.com/canonical/pragma-core/commit/479bf20f37d97a38c3aebc427b51789a73993f92))

### Features

* **design-system,code-standards:** states what a valid block, modifier and tier is as shapes ([#309](https://github.com/canonical/pragma-core/issues/309)) ([ea0a0cf](https://github.com/canonical/pragma-core/commit/ea0a0cf1487ce5ca24c4cdd593856ed7dd8fd239))
* **summon-component:** scaffolds documented custom properties in interleaved style ([#230](https://github.com/canonical/pragma-core/issues/230)) ([1658026](https://github.com/canonical/pragma-core/commit/1658026fc7c5c9b7ea5cccd5392927544763735f))


# [0.49.0](https://github.com/canonical/pragma-core/compare/v0.49.0-experimental.0...v0.49.0) (2026-12-05)

**Note:** Version bump only for package pragma-core





# [0.49.0-experimental.0](https://github.com/canonical/pragma-core/compare/v0.48.0...v0.49.0-experimental.0) (2026-12-05)

### Bug Fixes

* **ci:** checks out the repository before the release checks its branch ([#301](https://github.com/canonical/pragma-core/issues/301)) ([f28ffd5](https://github.com/canonical/pragma-core/commit/f28ffd5880894ca9f485a12774d020408b13d355))
* **ke:** fixes the findings of the SHACL validation review ([#282](https://github.com/canonical/pragma-core/issues/282)) ([0aae597](https://github.com/canonical/pragma-core/commit/0aae597bfd89b8bda02d38eb046514a456d5ae38))

### Features

* **code-standards:** allows tests of promised rejections by computed public types ([#286](https://github.com/canonical/pragma-core/issues/286)) ([c25b458](https://github.com/canonical/pragma-core/commit/c25b4588786892502ec66b359c9bf52d7dc686f0))
* **design-system:** checks that the token resolver's modifiers match the graph's modifier families ([#299](https://github.com/canonical/pragma-core/issues/299)) ([36950d7](https://github.com/canonical/pragma-core/commit/36950d737cc9aeb85f910ab1ad8799535a906f75))
* **design-system:** defines the modifier types and an entity sort order ([#288](https://github.com/canonical/pragma-core/issues/288)) ([6a3b3af](https://github.com/canonical/pragma-core/commit/6a3b3af403b43d86c33e9f10cd102531743b9f6e))
* **design-system:** orders the block and modifier types ([#296](https://github.com/canonical/pragma-core/issues/296)) ([67db106](https://github.com/canonical/pragma-core/commit/67db10661e0501cb2b68a074247e457b00a1fa63))
* **ke:** validates the store against SHACL shapes ([#280](https://github.com/canonical/pragma-core/issues/280)) ([18c21cb](https://github.com/canonical/pragma-core/commit/18c21cb0d2d258496e7879b94462cddfc9ed4769))
* **product-design:** add desk-map-blocks, mapping a product's views to design-system blocks ([#283](https://github.com/canonical/pragma-core/issues/283)) ([71c12ce](https://github.com/canonical/pragma-core/commit/71c12ce406677f24a5ae7672663fb9622a1015a9))
* **product-design:** add desk-plan-ladder, planning a product's work as a ladder ([#284](https://github.com/canonical/pragma-core/issues/284)) ([948b2cf](https://github.com/canonical/pragma-core/commit/948b2cf5a38aa0320e2f10fd846de0c3072d37fc))
* **summon-application,pragma-cli:** brings the application templates up to date with the reference apps ([#259](https://github.com/canonical/pragma-core/issues/259)) ([7d365c8](https://github.com/canonical/pragma-core/commit/7d365c87ef2f8558eaac0aa1f7835f1bded0cd02))
* **summon-application:** brings the React application templates to pragma-web 0.49.0 ([#290](https://github.com/canonical/pragma-core/issues/290)) ([de3c571](https://github.com/canonical/pragma-core/commit/de3c571cf7230d2108747d4c131f1f31547bbbfd))


# [0.48.0](https://github.com/canonical/pragma-core/compare/v0.47.0...v0.48.0) (2026-12-02)

### Features

* **product-design:** adds the product-design skills and the desk they fill ([#273](https://github.com/canonical/pragma-core/issues/273)) ([3f0af55](https://github.com/canonical/pragma-core/commit/3f0af55dd6edf49f75792e23a89a6855d00df738))
* **summon-application,pragma-cli:** adds a Svelte application generator ([#239](https://github.com/canonical/pragma-core/issues/239)) ([c34122c](https://github.com/canonical/pragma-core/commit/c34122c202e5f5b45d7b4e1a8a6d36a942207685))
* **summon-package,pragma-cli:** adds pragma create desk ([#274](https://github.com/canonical/pragma-core/issues/274)) ([da07832](https://github.com/canonical/pragma-core/commit/da07832b87cd1a5d64e950e20b957d0fb0eb8edc))


# [0.47.0](https://github.com/canonical/pragma-core/compare/v0.46.0...v0.47.0) (2026-11-26)

### Bug Fixes

* **code-standards:** decodes Turtle escapes in generated docs ([#138](https://github.com/canonical/pragma-core/issues/138)) ([0678097](https://github.com/canonical/pragma-core/commit/067809708e8e3a4576297d1fa2aa671056516067))
* **design-system,pragma-cli:** lands the follow-ups left out of the journey skills and the doctor version check ([#253](https://github.com/canonical/pragma-core/issues/253)) ([030691d](https://github.com/canonical/pragma-core/commit/030691d44b36194a815ae6aadb5a88b8196dceb6))
* **pragma-cli:** keeps packs written by another pragma version from crashing or under-counting ([#170](https://github.com/canonical/pragma-core/issues/170)) ([53f5338](https://github.com/canonical/pragma-core/commit/53f53383a7560e0aa7170537b674d3afe43721a6))
* **summon-application:** serves the application's own icons from public/icons in development ([#243](https://github.com/canonical/pragma-core/issues/243)) ([2cda360](https://github.com/canonical/pragma-core/commit/2cda3601a28dc71a9ae8a50e94ecffedb58bc0f4))

### Features

* **code-standards:** tightens eight code standards ([#249](https://github.com/canonical/pragma-core/issues/249)) ([288c789](https://github.com/canonical/pragma-core/commit/288c789666900c1e68565d710f0ea2e26e9d3203))
* **design-system:** adds the map-journeys skill for personas, jobs and journeys ([#250](https://github.com/canonical/pragma-core/issues/250)) ([f077e81](https://github.com/canonical/pragma-core/commit/f077e812b670a189b9d6eb53bee250410580f312))
* **design-system:** adds the model-domains skill for domains, paths, views and layouts ([#251](https://github.com/canonical/pragma-core/issues/251)) ([9187287](https://github.com/canonical/pragma-core/commit/9187287147978be91c8b0b1534b51922241a031a))
* **pragma-cli:** shows unreleased changes beside the version in info and doctor ([#252](https://github.com/canonical/pragma-core/issues/252)) ([b11b58c](https://github.com/canonical/pragma-core/commit/b11b58c1da37f880e291af93bf8afc00b0beedcc))
* **summon-package,pragma-cli:** adds a Storybook playground for prototyping with the design system ([#195](https://github.com/canonical/pragma-core/issues/195)) ([c0c37ea](https://github.com/canonical/pragma-core/commit/c0c37eaef14b4a91ad76cc486aaea34802766eab))
* **summon-package,pragma-cli:** asks for the playground's design-system packages in one multi-select ([#196](https://github.com/canonical/pragma-core/issues/196)) ([13f8cb9](https://github.com/canonical/pragma-core/commit/13f8cb9af1386f00b94d2744ee4bb7bfbee671ff))
* **summon-package,pragma-cli:** initialises a git repository in new playgrounds ([#197](https://github.com/canonical/pragma-core/issues/197)) ([ebbeb56](https://github.com/canonical/pragma-core/commit/ebbeb564cd8b6410bca669746f3c7f185932a5b6))


# [0.46.0](https://github.com/canonical/pragma-core/compare/v0.45.0...v0.46.0) (2026-11-14)

### Bug Fixes

* **ci:** forces stable releases through --force-conventional-graduate ([#157](https://github.com/canonical/pragma-core/issues/157)) ([9f21295](https://github.com/canonical/pragma-core/commit/9f2129591395d1487e7b874db7cd069303869b12))
* **ci:** restores npm publishing on ubuntu-26.04 runners ([#154](https://github.com/canonical/pragma-core/issues/154)) ([ba6647c](https://github.com/canonical/pragma-core/commit/ba6647c0cc6629e13c8a13ddefda52c9ba6a9027))
* **deps:** bumps dependency graphql to v17.1.0 ([#145](https://github.com/canonical/pragma-core/issues/145)) ([b4610f4](https://github.com/canonical/pragma-core/commit/b4610f4155e8d707bcfac2bfbd45060c2f863f88))
* **pragma-cli:** reports an update only for a strictly newer release ([#164](https://github.com/canonical/pragma-core/issues/164)) ([991dbb0](https://github.com/canonical/pragma-core/commit/991dbb0d5ea255f51ff926f5a1da3708439a55d6))
* **summon:** lists Storybook packages under devDependencies in genera… ([#142](https://github.com/canonical/pragma-core/issues/142)) ([75a95c8](https://github.com/canonical/pragma-core/commit/75a95c87f650069b5891fe22bbc9d01fd6c9c563))

### Features

* **ci:** adds a force_publish input to the release workflow ([#156](https://github.com/canonical/pragma-core/issues/156)) ([92ef1f6](https://github.com/canonical/pragma-core/commit/92ef1f64d0c3bf6d6c34bcdfd52360a71e1981e4))
* **pragma-cli:** returns the next-page cursor as structured meta ([#167](https://github.com/canonical/pragma-core/issues/167)) ([417759e](https://github.com/canonical/pragma-core/commit/417759e2ee44e90914d629c099d827d5f3e01c6a))


# [0.45.0](https://github.com/canonical/pragma-core/compare/v0.44.0...v0.45.0) (2026-11-13)

### Bug Fixes

* **code-standards:** writes the example titles of two git standards in the third person ([#83](https://github.com/canonical/pragma-core/issues/83)) ([b703cf8](https://github.com/canonical/pragma-core/commit/b703cf88b511dec50e59f02c8c92b1d98d188215))
* **summon-application:** pins pragma-web packages to pragma-web's release line ([#109](https://github.com/canonical/pragma-core/issues/109)) ([a816dfc](https://github.com/canonical/pragma-core/commit/a816dfc7350beeb515a8ba3c2e6f82ecfcbb1fea))
* **terrazzo-plugin-css:** refreshes the build snapshots after the palette update ([#128](https://github.com/canonical/pragma-core/issues/128)) ([d909c42](https://github.com/canonical/pragma-core/commit/d909c429bed2aa7fbab4afd9238d52dae4c65569))

### Features

* **code-standards:** exempts message-record members from the verb rule ([#121](https://github.com/canonical/pragma-core/issues/121)) ([07a0d74](https://github.com/canonical/pragma-core/commit/07a0d746dfb90431915277275c75388e9ec9fb04))
* **code-standards:** requires tests and coverage for testing/ helpers ([#122](https://github.com/canonical/pragma-core/issues/122)) ([ebf8f8f](https://github.com/canonical/pragma-core/commit/ebf8f8f8079dd3b6a5ca1d1e54e2f4c946cb31f6))
* **design-tokens:** publishes the motion duration and easing stratum ([#129](https://github.com/canonical/pragma-core/issues/129)) ([c11f6ec](https://github.com/canonical/pragma-core/commit/c11f6ecfa79aaae9925640fdac46751071140dc2))
* **design-tokens:** updates color palettes and semantic states ([#101](https://github.com/canonical/pragma-core/issues/101)) ([568e372](https://github.com/canonical/pragma-core/commit/568e372458da46cd367629ab8613682e9544779e))
* **summon-application:** port the boilerplate's application shell and dashboard ([#108](https://github.com/canonical/pragma-core/issues/108)) ([3571216](https://github.com/canonical/pragma-core/commit/3571216c93a1c8f002dd8c95d36fbc4a98eb26df))
* **summon-package:** scaffolds a Svelte library when --framework is svelte ([#46](https://github.com/canonical/pragma-core/issues/46)) ([c5a6055](https://github.com/canonical/pragma-core/commit/c5a6055c5dab831f8d867b5eb06d3024b0085557))


# [0.44.0](https://github.com/canonical/pragma-core/compare/v0.43.0...v0.44.0) (2026-10-23)

### Bug Fixes

* **anatomy-dsl:** reject anatomy YAML with syntax errors ([#69](https://github.com/canonical/pragma-core/issues/69)) ([b01e6d4](https://github.com/canonical/pragma-core/commit/b01e6d4ae6484172b265bbb5ad4bf0aa86169207))
* **deps:** bumps dependency ejs to v6 ([#36](https://github.com/canonical/pragma-core/issues/36)) ([e39bf6e](https://github.com/canonical/pragma-core/commit/e39bf6e1314888943dfa51f973f886c4b0e7aa35))
* **deps:** bumps dependency ejs to v7 ([#88](https://github.com/canonical/pragma-core/issues/88)) ([e9f7c06](https://github.com/canonical/pragma-core/commit/e9f7c06d3d1fe8816b5012b6105e8bdd23c9e6ee))
* **deps:** bumps dependency ink to v8 ([#89](https://github.com/canonical/pragma-core/issues/89)) ([1733c7a](https://github.com/canonical/pragma-core/commit/1733c7a577ccf88881d7dd6f1542a872ae98c2c9))
* **deps:** bumps dependency zod to v4 ([#38](https://github.com/canonical/pragma-core/issues/38)) ([b2af7d8](https://github.com/canonical/pragma-core/commit/b2af7d8aed95e73b25143c74c9374e66e7ac9635))
* **design-system:** report every anatomy the sync skips, on every run ([#71](https://github.com/canonical/pragma-core/issues/71)) ([34aba1d](https://github.com/canonical/pragma-core/commit/34aba1d8cf56160ddbecfc3b8ae39e3c6cf065dd))
* **design-system:** skip and report an anatomy that does not parse instead of blocking the sync ([#52](https://github.com/canonical/pragma-core/issues/52)) ([baeb84f](https://github.com/canonical/pragma-core/commit/baeb84f453620258810c020d43c873b3e2ca563f))
* **lit,packaging:** name test files `.test.ts(x)` in examples ([#56](https://github.com/canonical/pragma-core/issues/56)) ([b31e5bb](https://github.com/canonical/pragma-core/commit/b31e5bbbf668f3d016ed603dbab224b6504899a8))
* **pragma-cli:** read the implementation graph from canonical/pragma-web ([#43](https://github.com/canonical/pragma-core/issues/43)) ([f328d77](https://github.com/canonical/pragma-core/commit/f328d77bba26eb569bf404b8b9bd16f4412b63d0))
* **pragma-cli:** report real instance counts, including blank-node instances ([#48](https://github.com/canonical/pragma-core/issues/48)) ([410907e](https://github.com/canonical/pragma-core/commit/410907e981f42de7ba9b3979f38686728ef8b499))
* **pragma-cli:** setup and doctor detect skills that no longer match what the CLI ships ([#60](https://github.com/canonical/pragma-core/issues/60)) ([bfe159b](https://github.com/canonical/pragma-core/commit/bfe159baa9b84a46afae128c798776b5fcb0bb76))
* **pragma-cli:** setup shows one line per row by default and the per-file detail behind a flag ([#62](https://github.com/canonical/pragma-core/issues/62)) ([685b6f4](https://github.com/canonical/pragma-core/commit/685b6f41c13afee19f4508813f3cca6d8f36a4df))
* **renovate-config:** keeps Biome and its config in one pull request ([#93](https://github.com/canonical/pragma-core/issues/93)) ([7b58916](https://github.com/canonical/pragma-core/commit/7b58916898ea30d9e598a0722e7ab3dcf0dbfc13))
* **summon-application:** generate React application tests as *.test.ts(x) ([#67](https://github.com/canonical/pragma-core/issues/67)) ([223f980](https://github.com/canonical/pragma-core/commit/223f9806f4dc704917451f67c1a907863d1b4bb3))
* **summon-component:** locate the component, not its name, in the generated Svelte render test ([#44](https://github.com/canonical/pragma-core/issues/44)) ([55125b7](https://github.com/canonical/pragma-core/commit/55125b7e521558da2e52e4da3d4dffde8976ad5b))
* **summon:** stamp scaffolded files "Scaffolded by", not "Generated by" ([#40](https://github.com/canonical/pragma-core/issues/40)) ([c89e43b](https://github.com/canonical/pragma-core/commit/c89e43bea929d442d20fef7d668e6e36ff68eb69))
* **terrazzo-lsp-extension:** keep @types/vscode at the VS Code floor the extension supports ([#45](https://github.com/canonical/pragma-core/issues/45)) ([a28a237](https://github.com/canonical/pragma-core/commit/a28a2375e17556235108ee29398794c22234cd54))
* **transform:** trim the whitespace a text cell carries from the document ([#53](https://github.com/canonical/pragma-core/issues/53)) ([009cc5c](https://github.com/canonical/pragma-core/commit/009cc5ccba0d69f0db5c69fe5045d198432fea74))

### Features

* **anatomy-dsl:** add a check command for anatomy YAML files ([#61](https://github.com/canonical/pragma-core/issues/61)) ([c385c0d](https://github.com/canonical/pragma-core/commit/c385c0d88800571199725a252a6d9d459e7042b6))
* **code-standards:** adds storybook iframe-preview standard for container-escaping elements ([#99](https://github.com/canonical/pragma-core/issues/99)) ([4347a76](https://github.com/canonical/pragma-core/commit/4347a76cdf89d11e90ee02e0354a6eb6fb437742))
* **code-standards:** makes pull request titles contractual ([#81](https://github.com/canonical/pragma-core/issues/81)) ([cef00ef](https://github.com/canonical/pragma-core/commit/cef00ef2429ed47234bb0589b85c8f7c256b0447))
* **design-system:** follow each write to its mutation status before reconciling ([#54](https://github.com/canonical/pragma-core/issues/54)) ([4230939](https://github.com/canonical/pragma-core/commit/423093987433df1ea0788b6394cf95cf7a4a5f0b))
* **harnesses:** adds Junie, detected from any JetBrains IDE ([#107](https://github.com/canonical/pragma-core/issues/107)) ([ca69fc2](https://github.com/canonical/pragma-core/commit/ca69fc2f92e07266b7d87ec51eaf9e76355dc40e))
* **harnesses:** register pi as an MCP harness ([#39](https://github.com/canonical/pragma-core/issues/39)) ([8ea3d3b](https://github.com/canonical/pragma-core/commit/8ea3d3bae6498e01adeea4504eb4b04d0c128f0f))
* **ke,pragma-cli:** adds a sha256 sidecar that lets verified store caches load leniently ([#100](https://github.com/canonical/pragma-core/issues/100)) ([b9777eb](https://github.com/canonical/pragma-core/commit/b9777eb7e0fa7c03679e5e4d4259c165118b3d0e))
* **packaging:** require a declared Node engines floor ([#59](https://github.com/canonical/pragma-core/issues/59)) ([5cd13b4](https://github.com/canonical/pragma-core/commit/5cd13b4f94fcfd2178498961eb0e1e5d3d6d4f30))


# [0.43.0](https://github.com/canonical/pragma-core/compare/v0.43.0-experimental.1...v0.43.0) (2026-09-30)

### Features

* **renovate-config:** group each pragma-core release into one pull request ([#19](https://github.com/canonical/pragma-core/issues/19)) ([cb01cbd](https://github.com/canonical/pragma-core/commit/cb01cbd1445415f78a613478036718fa8548ad42))


# [0.43.0-experimental.1](https://github.com/canonical/pragma-core/compare/v0.43.0-experimental.0...v0.43.0-experimental.1) (2026-09-29)

### Bug Fixes

* **design-system:** drop the token-ontology override ([#17](https://github.com/canonical/pragma-core/issues/17)) ([2fd8d74](https://github.com/canonical/pragma-core/commit/2fd8d74bcf3d1e31e487c593d9159cd99253df90))


# 0.43.0-experimental.0 (2026-09-29)

### Features

* **cli:** add the pragma and summon CLIs ([#15](https://github.com/canonical/pragma-core/issues/15)) ([15a28fb](https://github.com/canonical/pragma-core/commit/15a28fb2e38f1f1bcd75b62bc48a5be5be5a9584))
* **configs:** add the Biome, TypeScript and Renovate configurations ([#2](https://github.com/canonical/pragma-core/issues/2)) ([50b7ae6](https://github.com/canonical/pragma-core/commit/50b7ae67b11a4e5d298c41d8d9c4ad3bbb21b9b5))
* **engine:** add ke and ke-graphql ([#7](https://github.com/canonical/pragma-core/issues/7)) ([be6ed77](https://github.com/canonical/pragma-core/commit/be6ed77966f1f1ca6f9418d4bc8c77797be99f24))
* **integrations:** add harnesses ([#8](https://github.com/canonical/pragma-core/issues/8)) ([2b37408](https://github.com/canonical/pragma-core/commit/2b37408022e85a41d85b4a2635302d9a37bdae39))
* **semantics:** add the token ontology, anatomy DSL, design system and code standards ([#11](https://github.com/canonical/pragma-core/issues/11)) ([69324c5](https://github.com/canonical/pragma-core/commit/69324c5093045e3c3dc6f77c3ebef567b86470eb))
* **shared:** add task and utils ([#5](https://github.com/canonical/pragma-core/issues/5)) ([3e2ebff](https://github.com/canonical/pragma-core/commit/3e2ebff2569468dbe5996b321ac1dd29b558286f))
* **summon:** add the generator engine and its generators ([#14](https://github.com/canonical/pragma-core/issues/14)) ([257b038](https://github.com/canonical/pragma-core/commit/257b03808d58cc41a616a2cd6f596427305149e8))
* **tokens:** add the design tokens and their build and editor tooling ([#6](https://github.com/canonical/pragma-core/issues/6)) ([bca2af5](https://github.com/canonical/pragma-core/commit/bca2af534525025579b60a440c358f4a7a30886d))
* **tools:** add webarchitect, the architecture checker every package runs ([#4](https://github.com/canonical/pragma-core/issues/4)) ([ccabbbd](https://github.com/canonical/pragma-core/commit/ccabbbdf4112e3ad5d92328c571f8daaf5ec8519))
