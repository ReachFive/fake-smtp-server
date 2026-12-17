# Release guide

1. Start a release branch from `master`.

    ```sh
    git checkout -b release/x.y.z origin/master
    ```

2. Bump the version, following [semver](https://semver.org). This updates `package.json` and `package-lock.json`.

    ```sh
    npm version --no-git-tag-version [major | minor | patch]
    ```

3. Add a section for the new version at the top of [CHANGELOG.md](CHANGELOG.md).

4. Commit, push and open a pull request named `release: x.y.z`.

5. Once it is merged, create the GitHub release on the merge commit. This also creates the `vx.y.z` tag.

    ```sh
    git checkout master && git pull
    gh release create vx.y.z --target master --title vx.y.z --notes "<the version's section of CHANGELOG.md>"
    ```

   The [Deploy Release](.github/workflows/deploy-release.yml) workflow runs on the tag. It checks that the tag matches
   `package.json`, builds, runs `npm run smoke:package`, then publishes
   [`@reachfive/fake-smtp-server`](https://www.npmjs.com/package/@reachfive/fake-smtp-server) to npm. If it fails,
   nothing is published: fix the problem, delete the release and the tag, and start this step again.

There is no Docker Hub image to publish. `ciam-app` builds its own image from the npm package, so bump the version
there to use the release.

## npm publishing

The workflow publishes with [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) (OIDC). The
repository stores no npm token. A package owner has to declare the trusted publisher once, in the package settings on
npmjs.com:

| Field | Value |
|---|---|
| Publisher | GitHub Actions |
| Organization or user | `ReachFive` |
| Repository | `fake-smtp-server` |
| Workflow filename | `deploy-release.yml` |
| Environment name | (empty) |
| Allowed actions | `npm publish` |
