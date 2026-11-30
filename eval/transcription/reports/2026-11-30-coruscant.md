# Notare transcription evaluation

Run: `2026-11-30T02:06:14.462252+00:00` on `coruscant`.

Hardware: 12th Gen Intel(R) Core(TM) i5-12400F; 12 logical CPUs; 15780 MiB RAM.

## Results

| Engine | Case | Status | WER | CER | RTF | First token (s) | Peak MiB | Script |
|---|---|---:|---:|---:|---:|---:|---:|---|
| parakeet-sherpa-cpu | english-clean-a | ok | 0.000 | 0.000 | 0.835 | — | — | latin |
| parakeet-sherpa-cpu | english-clean-b | ok | 0.000 | 0.000 | 0.871 | — | — | latin |
| parakeet-sherpa-cpu | english-noisy | ok | 0.000 | 0.000 | 0.786 | — | — | latin |
| parakeet-sherpa-cpu | meeting-multispeaker | ok | 0.000 | 0.000 | 0.231 | — | — | latin |
| parakeet-sherpa-cpu | long-meeting-fixed | ok | 0.000 | 0.000 | 0.130 | — | — | latin |
| remote-openai-whisper | english-clean-a | skipped | — | — | — | — | — | — |
| remote-openai-whisper | hindi-clean | skipped | — | — | — | — | — | — |
| remote-openai-whisper | hinglish-roman | skipped | — | — | — | — | — | — |
| remote-openai-whisper | english-noisy | skipped | — | — | — | — | — | — |
| remote-openai-whisper | meeting-multispeaker | skipped | — | — | — | — | — | — |
| remote-openai-whisper | long-meeting-fixed | skipped | — | — | — | — | — | — |
| whisper-large-v3-turbo-cpu | english-clean-a | ok | 0.000 | 0.000 | 1.897 | — | 1320.6 | latin |
| whisper-large-v3-turbo-cpu | english-clean-b | ok | 0.000 | 0.000 | 1.892 | — | 1320.9 | latin |
| whisper-large-v3-turbo-cpu | hindi-clean | ok | 0.200 | 0.045 | 1.842 | — | 1323.1 | devanagari |
| whisper-large-v3-turbo-cpu | hinglish-roman | ok | 0.750 | 0.563 | 5.946 | — | 1321.7 | mixed |
| whisper-large-v3-turbo-cpu | english-noisy | ok | 0.045 | 0.011 | 1.946 | — | 1321.0 | latin |
| whisper-large-v3-turbo-cpu | meeting-multispeaker | ok | 0.000 | 0.000 | 0.993 | — | 1365.2 | latin |
| whisper-large-v3-turbo-cpu | long-meeting-fixed | ok | 0.000 | 0.000 | 0.606 | — | 1368.6 | latin |
| whisper-tiny-cpu | english-clean-a | skipped | — | — | — | — | — | — |
| whisper-tiny-cpu | english-clean-b | skipped | — | — | — | — | — | — |
| whisper-tiny-cpu | hindi-clean | skipped | — | — | — | — | — | — |
| whisper-tiny-cpu | hinglish-roman | skipped | — | — | — | — | — | — |
| whisper-tiny-cpu | english-noisy | skipped | — | — | — | — | — | — |
| whisper-tiny-cpu | meeting-multispeaker | skipped | — | — | — | — | — | — |
| whisper-tiny-cpu | long-meeting-fixed | skipped | — | — | — | — | — | — |
| whisper-small-cpu | english-clean-a | skipped | — | — | — | — | — | — |
| whisper-small-cpu | english-clean-b | skipped | — | — | — | — | — | — |
| whisper-small-cpu | hindi-clean | skipped | — | — | — | — | — | — |
| whisper-small-cpu | hinglish-roman | skipped | — | — | — | — | — | — |
| whisper-small-cpu | english-noisy | skipped | — | — | — | — | — | — |
| whisper-small-cpu | meeting-multispeaker | skipped | — | — | — | — | — | — |
| whisper-small-cpu | long-meeting-fixed | skipped | — | — | — | — | — | — |
| parakeet-cpu | english-clean-a | skipped | — | — | — | — | — | — |
| parakeet-cpu | english-clean-b | skipped | — | — | — | — | — | — |
| parakeet-cpu | hindi-clean | skipped | — | — | — | — | — | — |
| parakeet-cpu | hinglish-roman | skipped | — | — | — | — | — | — |
| parakeet-cpu | english-noisy | skipped | — | — | — | — | — | — |
| parakeet-cpu | meeting-multispeaker | skipped | — | — | — | — | — | — |
| parakeet-cpu | long-meeting-fixed | skipped | — | — | — | — | — | — |
| voxtral-cpu | english-clean-a | ok | 0.227 | 0.239 | 2.779 | — | 5679.4 | latin |
| voxtral-cpu | english-clean-b | ok | 0.100 | 0.079 | 2.849 | — | 5680.2 | latin |
| voxtral-cpu | hindi-clean | ok | 0.467 | 0.299 | 2.846 | — | 5679.9 | devanagari |
| voxtral-cpu | hinglish-roman | ok | 0.958 | 0.639 | 2.079 | — | 5680.3 | latin |
| voxtral-cpu | english-noisy | ok | 0.227 | 0.239 | 2.808 | — | 5679.8 | latin |
| voxtral-cpu | meeting-multispeaker | ok | 0.476 | 0.476 | 1.446 | — | 5682.6 | latin |
| voxtral-cpu | long-meeting-fixed | ok | 0.390 | 0.388 | 0.957 | — | 5684.9 | latin |
| voxtral-cpu | long-meeting-sentence | ok | 0.424 | 0.424 | 1.222 | — | 5684.6 | latin |
| remote-whisper | english-clean-a | skipped | — | — | — | — | — | — |
| remote-whisper | hindi-clean | skipped | — | — | — | — | — | — |
| remote-whisper | hinglish-roman | skipped | — | — | — | — | — | — |
| remote-whisper | english-noisy | skipped | — | — | — | — | — | — |
| remote-whisper | meeting-multispeaker | skipped | — | — | — | — | — | — |
| remote-whisper | long-meeting-fixed | skipped | — | — | — | — | — | — |

`—` for first-token latency means it is not exposed by the batch engine; it is not treated as zero.

## Exact outputs

### parakeet-sherpa-cpu × english-clean-a

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future.

### parakeet-sherpa-cpu × english-clean-b

Reference:

> I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> I whirled round, and there, on one of those dry gravel beds, was the biggest snake I had ever seen.

### parakeet-sherpa-cpu × english-noisy

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future.

### parakeet-sherpa-cpu × meeting-multispeaker

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen.

### parakeet-sherpa-cpu × long-meeting-fixed

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen.

### remote-openai-whisper × english-clean-a

skipped: missing environment: NOTARE_EVAL_REMOTE_OPENAI_URL, NOTARE_EVAL_REMOTE_MODEL

### remote-openai-whisper × hindi-clean

skipped: missing environment: NOTARE_EVAL_REMOTE_OPENAI_URL, NOTARE_EVAL_REMOTE_MODEL

### remote-openai-whisper × hinglish-roman

skipped: missing environment: NOTARE_EVAL_REMOTE_OPENAI_URL, NOTARE_EVAL_REMOTE_MODEL

### remote-openai-whisper × english-noisy

skipped: missing environment: NOTARE_EVAL_REMOTE_OPENAI_URL, NOTARE_EVAL_REMOTE_MODEL

### remote-openai-whisper × meeting-multispeaker

skipped: missing environment: NOTARE_EVAL_REMOTE_OPENAI_URL, NOTARE_EVAL_REMOTE_MODEL

### remote-openai-whisper × long-meeting-fixed

skipped: missing environment: NOTARE_EVAL_REMOTE_OPENAI_URL, NOTARE_EVAL_REMOTE_MODEL

### whisper-large-v3-turbo-cpu × english-clean-a

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future.

### whisper-large-v3-turbo-cpu × english-clean-b

Reference:

> I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen.

### whisper-large-v3-turbo-cpu × hindi-clean

Reference:

> प्रसिद्द कबीर अध्येता पुरुषोत्तम अग्रवाल का यह शोध आलेख उस रामानंद की खोज करता है

Output:

> प्रसिद्ध कबीर अध्येता पुरुशोत्तम अग्रवाल का यह शोध आलेक उस रामानंद की खोज करता है.

### whisper-large-v3-turbo-cpu × hinglish-roman

Reference:

> doston bash mein nested aur multilevel if statement ke spoken tutorial mein aapka swagat hai is tutorial mein hum nimn ke baare mein seekhenge

Output:

> दोस्तों, bash में nested और multi-level if statement के spoken tutorial में आपका स्वागत है। इस tutorial में हम निम्न के बारे में सीखेंगे।

### whisper-large-v3-turbo-cpu × english-noisy

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE

Output:

> He was in a fevered state of mind, owing to the blight his wife's actions threatened to cast upon his entire future.

### whisper-large-v3-turbo-cpu × meeting-multispeaker

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen.

### whisper-large-v3-turbo-cpu × long-meeting-fixed

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen.

### whisper-tiny-cpu × english-clean-a

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-tiny-cpu × english-clean-b

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-tiny-cpu × hindi-clean

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-tiny-cpu × hinglish-roman

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-tiny-cpu × english-noisy

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-tiny-cpu × meeting-multispeaker

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-tiny-cpu × long-meeting-fixed

skipped: missing environment: NOTARE_EVAL_WHISPER_TINY

### whisper-small-cpu × english-clean-a

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### whisper-small-cpu × english-clean-b

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### whisper-small-cpu × hindi-clean

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### whisper-small-cpu × hinglish-roman

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### whisper-small-cpu × english-noisy

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### whisper-small-cpu × meeting-multispeaker

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### whisper-small-cpu × long-meeting-fixed

skipped: missing environment: NOTARE_EVAL_WHISPER_SMALL

### parakeet-cpu × english-clean-a

skipped: missing environment: NOTARE_EVAL_PARAKEET

### parakeet-cpu × english-clean-b

skipped: missing environment: NOTARE_EVAL_PARAKEET

### parakeet-cpu × hindi-clean

skipped: missing environment: NOTARE_EVAL_PARAKEET

### parakeet-cpu × hinglish-roman

skipped: missing environment: NOTARE_EVAL_PARAKEET

### parakeet-cpu × english-noisy

skipped: missing environment: NOTARE_EVAL_PARAKEET

### parakeet-cpu × meeting-multispeaker

skipped: missing environment: NOTARE_EVAL_PARAKEET

### parakeet-cpu × long-meeting-fixed

skipped: missing environment: NOTARE_EVAL_PARAKEET

### voxtral-cpu × english-clean-a

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE

Output:

> He was in a fevered state of mind, owing to the threat his wife had cast upon his entire future.

### voxtral-cpu × english-clean-b

Reference:

> I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> I went around and there on one of those dry gravel beds was the biggest snake I had ever seen.

### voxtral-cpu × hindi-clean

Reference:

> प्रसिद्द कबीर अध्येता पुरुषोत्तम अग्रवाल का यह शोध आलेख उस रामानंद की खोज करता है

Output:

> प्रसिद्ध कबीरा अध्यापक प्रो. अग्रवाल का यह शोध रामानुज की खोज करता है।

### voxtral-cpu × hinglish-roman

Reference:

> doston bash mein nested aur multilevel if statement ke spoken tutorial mein aapka swagat hai is tutorial mein hum nimn ke baare mein seekhenge

Output:

> Friends, welcome to the tutorial on nested and multi-level if statements in bash. In this tutorial, we will learn about NIM.

### voxtral-cpu × english-noisy

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE

Output:

> He was in a fevered state of mind, owing to the threat his wife had cast upon his entire future.

### voxtral-cpu × meeting-multispeaker

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. "Ever seen?"

### voxtral-cpu × long-meeting-fixed

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. "I had ever seen. He was in a feavered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I world round and there on one of those dry gravel beds was the biggest snake I had ever seen."

### voxtral-cpu × long-meeting-sentence

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. I world round and there on one of those dry gravel beds was the biggest snake I had ever seen. He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. I went around and there on one of those dry gravel beds was the biggest snake I had ever seen.

### remote-whisper × english-clean-a

skipped: missing environment: NOTARE_EVAL_REMOTE_URL

### remote-whisper × hindi-clean

skipped: missing environment: NOTARE_EVAL_REMOTE_URL

### remote-whisper × hinglish-roman

skipped: missing environment: NOTARE_EVAL_REMOTE_URL

### remote-whisper × english-noisy

skipped: missing environment: NOTARE_EVAL_REMOTE_URL

### remote-whisper × meeting-multispeaker

skipped: missing environment: NOTARE_EVAL_REMOTE_URL

### remote-whisper × long-meeting-fixed

skipped: missing environment: NOTARE_EVAL_REMOTE_URL

## Voxtral chunking result

Sentence-aware chunking worsened WER on the fixed turn-boundary case for `voxtral-cpu`: 0.390 fixed versus 0.424 sentence-aware; RTF 0.957 versus 1.222.

This single licensed English fixture answers the scoped experiment; it does not justify a product-behavior change without the wider real-audio matrix.

## Hinglish gate

Automated WER/CER and script detection do not establish semantic or code-mix quality. The verdict needs a fluent human before release.
