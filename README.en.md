# Matrix Studio · 矩阵工坊

[中文](README.md) · [MIT license](LICENSE) · [Security](SECURITY.md)

Matrix Studio is a local publishing dashboard for creators. Prepare a video once, select multiple accounts, then follow each task separately. It also handles Xiaohongshu photo posts and plain-text WeChat Official Account articles with one cover image. The interface is in Simplified Chinese.

![Dashboard with synthetic data](docs/screenshots/dashboard.png)

## Run locally

Install Node.js 22.13 or later and Microsoft Edge. From the repository root, run

```sh
npm ci
npm start
```

Open [the local dashboard](http://127.0.0.1:3210). To use an installed Chrome browser, copy `.env.example` to `.env` and set `DOUFLOW_BROWSER_CHANNEL=chrome`. Keep the computer and server running for scheduled tasks.

## Before you submit

The web UI defaults to automatic publication. Choose **确认后发布** for manual confirmation, and check the target accounts. Withdrawing an item may delete a live post. Always verify ambiguous results on the platform before retrying.

The adapters use Playwright with creator dashboards for Douyin, Xiaohongshu, Kuaishou, WeChat Channels and WeChat Official Accounts. Account permissions and page changes affect compatibility. This release was tested with simulated workflows. No real posts were published for the release.

The local dashboard has no user authentication. Do not expose it through a reverse proxy or tunnel. Keep the entire `data/` folder private, including browser profiles, uploads, screenshots and SQLite files. Use only accounts you are authorized to manage and follow the respective platform rules.

## Development

Run `npm test` for local logic and HTTP tests, `npm run test:ui` for a headless Edge run with synthetic data and `npm run check:repo` in a Git checkout to review tracked files. See [the architecture notes](docs/architecture.md) and [contribution guide](CONTRIBUTING.md).