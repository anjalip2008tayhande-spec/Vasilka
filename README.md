# Vasilka

Vasilka turns a GitHub repository URL into a source-linked, beginner-oriented contributor field guide. The first version is intentionally dependency-free: a Node.js HTTP server retrieves repository data from GitHub’s public REST API, while a small browser UI renders a responsive report that can be printed or saved as PDF.

## Run locally

Requires Node.js 20 or newer.

```powershell
node server.mjs
```

Open [http://localhost:3000](http://localhost:3000), paste a GitHub repository URL, and choose **Print / Save PDF** after the report appears. Set `PORT` to use another local port.

## MVP workflow

1. Validate an `https://github.com/owner/repository` URL.
2. Retrieve repository metadata, language counts, the recursive tree, Markdown files, open issues, and open pull requests through GitHub REST.
3. Render file indexes, concise excerpts, evidence links, a heuristic issue shortlist, communication guidance, and a contribution roadmap.
4. Print the report to PDF from the browser. Links remain clickable in standard browser PDF output.

The optional token is used only for GitHub API requests handled by the local process; it is not persisted. Repository scripts are never executed. Repository content is treated as untrusted source material.

## Current scope and known limits

- Documentation summaries use the first sentences of retrieved Markdown, not an LLM. There is no model key or provider configured in this MVP.
- Issue ranking uses labels, text signals, assignment visibility, and recency. It does not inspect comments, verify work in progress, or claim that an issue is free.
- The report explicitly asks contributors to verify issue status and discuss availability with maintainers.
- The recursive tree and documentation retrieval are capped for predictable API use; truncated results are identified where possible.
- Repository architecture and file roles are presented as navigation cues, not inferred facts.
- PDF export uses browser printing. A dedicated PDF engine with bookmarks, tagged accessibility, and fillable checklists is a later enhancement.
- The app does not execute repository code or provide private-repository authentication guarantees beyond GitHub API permissions.

## Structure

```text
server.mjs       HTTP server, GitHub REST integration, URL validation
public/index.html Home page and report mount point
public/styles.css Responsive neo-brutalist UI and print styles
public/app.js     Report rendering and browser PDF export
```
