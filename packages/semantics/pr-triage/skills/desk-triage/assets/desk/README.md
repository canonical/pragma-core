# PR triage desk

Open `index.html` in a browser. No server or account is needed to use this saved
desk. All six tabs read the same `triage-data.js` snapshot.

- **Info** records scope, limitations, rulings and questions.
- **Progress** shows how observation, grouping and sample review feed decisions.
- **Graph** shows closing links and pull request stacks.
- **Topics** filters the queue and opens each researched item's decision and evidence.
- **Reviews** shows the shortlist and nested full review sections.
- **Sample** shows selected items using the same view as Topics.

Keep the run JSON alongside this folder or in your history. Refresh the desk with
the `desk-triage` renderer's `--refresh` option so it does not replace the tabs or
style files. Omitting saved topic rules, overrides, rulings and questions preserves
them. A recommendation isn't a submitted review or a maintainer ruling.
