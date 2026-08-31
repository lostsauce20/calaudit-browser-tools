# Third-Party Notices

This repository includes or references third-party software. Their licenses apply independently of the CalAudit source code.

## jsPDF 2.5.1

Bundled file:

- `privacy-scrubber/jspdf.umd.min.js`

The distributed file contains its upstream license notice. jsPDF 2.5.1 is distributed under the MIT License. The copyright and permission notice embedded in the file must be retained when redistributing it.

Upstream project: https://github.com/parallax/jsPDF

## PDF.js

Bundled files:

- `privacy-scrubber/pdf.min.js`
- `privacy-scrubber/pdf.worker.min.js`

The distributed files contain the Mozilla Foundation license notice and state that they are licensed under the Apache License, Version 2.0.

Upstream project: https://github.com/mozilla/pdf.js

## Transformers.js / Hugging Face model assets

The audio transcriber loads `@huggingface/transformers` version 3.8.1 at runtime from jsDelivr and may fetch model assets from Hugging Face after model initialization. Those files are not bundled in this repository and remain subject to their respective upstream licenses and model terms.

Runtime import used by the worker:

```text
https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1
```

Upstream project: https://github.com/huggingface/transformers.js

---

This notice is informational and is not a substitute for reviewing the complete upstream license texts and any model-specific terms before redistribution.
