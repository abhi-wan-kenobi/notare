# Notare transcription evaluation

Run: `2026-11-30T02:43:58.773203+00:00` on `coruscant`.

Hardware: 12th Gen Intel(R) Core(TM) i5-12400F; 12 logical CPUs; 15780 MiB RAM.

## Results

| Engine | Case | Status | WER | CER | RTF | First token (s) | Peak MiB | Script |
|---|---|---:|---:|---:|---:|---:|---:|---|
| parakeet-sherpa-cpu | english-clean-a | ok | 0.000 | 0.000 | 0.813 | — | — | latin |
| parakeet-sherpa-cpu | english-clean-b | ok | 0.000 | 0.000 | 0.778 | — | — | latin |
| parakeet-sherpa-cpu | english-noisy | ok | 0.000 | 0.000 | 0.778 | — | — | latin |
| parakeet-sherpa-cpu | meeting-multispeaker | ok | 0.022 | 0.003 | 0.214 | — | — | latin |
| parakeet-sherpa-cpu | long-meeting-fixed | ok | 0.020 | 0.005 | 0.127 | — | — | latin |
| remote-openai-whisper | english-clean-a | skipped | — | — | — | — | — | — |
| remote-openai-whisper | hindi-clean | skipped | — | — | — | — | — | — |
| remote-openai-whisper | hinglish-roman | skipped | — | — | — | — | — | — |
| remote-openai-whisper | english-noisy | skipped | — | — | — | — | — | — |
| remote-openai-whisper | meeting-multispeaker | skipped | — | — | — | — | — | — |
| remote-openai-whisper | long-meeting-fixed | skipped | — | — | — | — | — | — |
| whisper-large-v3-turbo-cpu | english-clean-a | ok | 0.000 | 0.000 | 1.863 | — | 1320.6 | latin |
| whisper-large-v3-turbo-cpu | english-clean-b | ok | 0.000 | 0.000 | 1.860 | — | 1320.5 | latin |
| whisper-large-v3-turbo-cpu | hindi-clean | ok | 0.400 | 0.122 | 1.157 | — | 1321.8 | devanagari |
| whisper-large-v3-turbo-cpu | hinglish-roman | ok | 0.750 | 0.563 | 5.943 | — | 1321.5 | mixed |
| whisper-large-v3-turbo-cpu | english-noisy | ok | 0.045 | 0.011 | 1.858 | — | 1320.7 | latin |
| whisper-large-v3-turbo-cpu | meeting-multispeaker | ok | 0.022 | 0.003 | 0.905 | — | 1363.6 | latin |
| whisper-large-v3-turbo-cpu | long-meeting-fixed | ok | 0.015 | 0.003 | 0.583 | — | 1366.8 | latin |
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
| voxtral-cpu | english-clean-a | ok | 0.227 | 0.239 | 2.724 | — | 5656.0 | latin |
| voxtral-cpu | english-clean-b | ok | 0.100 | 0.079 | 2.847 | — | 5679.6 | latin |
| voxtral-cpu | hindi-clean | ok | 0.467 | 0.409 | 2.008 | — | 5680.1 | devanagari |
| voxtral-cpu | hinglish-roman | ok | 0.958 | 0.639 | 2.019 | — | 5679.7 | latin |
| voxtral-cpu | english-noisy | ok | 0.227 | 0.239 | 2.884 | — | 5678.9 | latin |
| voxtral-cpu | meeting-multispeaker | ok | 0.066 | 0.059 | 1.459 | — | 5681.5 | latin |
| voxtral-cpu | long-meeting-fixed | ok | 0.103 | 0.097 | 0.992 | — | 5684.0 | latin |
| voxtral-cpu | long-meeting-sentence | ok | 0.108 | 0.082 | 0.990 | — | 5683.6 | latin |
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

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there, on one of those dry gravel beds, was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand, or there would be trouble. It did not matter what he did. I know, I'm just awful, Jim. I was so scared Hurstwood walked the floor, mentally arranging the chief points of his situation.

### parakeet-sherpa-cpu × long-meeting-fixed

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION I NEVER KNOW YOU WAS SO BRAVE JIM SHE WENT ON COMFORTINGLY HE ALSO THOUGHT OF HIS MANAGERIAL POSITION A FAINT FETID SMELL CAME FROM HIM AND A THREAD OF GREEN LIQUID OOZED FROM HIS CRUSHED HEAD HOW WOULD THE PAPERS TALK ABOUT IT LOOK TONY THAT'S HIS POISON I SAID MANY LITTLE WRINKLES GATHERED BETWEEN HIS EYES AS HE CONTEMPLATED THIS AND HIS BROW MOISTENED I EXPLAINED TO ANTONIA HOW THIS MEANT THAT HE WAS TWENTY FOUR YEARS OLD THAT HE MUST HAVE BEEN THERE WHEN WHITE MEN FIRST CAME LEFT ON FROM BUFFALO AND INDIAN TIMES HE COULD ARRANGE THAT SATISFACTORILY FOR CARRIE WOULD BE GLAD TO WAIT IF NECESSARY

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there, on one of those dry gravel beds, was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand, or there would be trouble. It did not matter what he did. I know I'm just awful, Jim. I was so scared. Hurstwood walked the floor, mentally arranging the chief points of his situation. I never knew you was so brave, Jim, she went on comfortingly. He also thought of his managerial position. A faint, fetid smell came from him, and a thread of green liquid oozed from his crushed head. How would the papers talk about it? Look, Tony, that's his poison, I said. Many little wrinkles gathered between his eyes as he contemplated this, and his brow moistened. I explained to Antonia how this meant that he was twenty four years old, that he must have been there when white men first came, left on from Buffalo in Indian times. He could arrange that satisfactorily, for Carrie would be glad to wait if necessary.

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

> मेजरकेन खाना भूमध्य सागर में समान क्षेत्रों की तरह रोटी सब्जियों और मांस विशेष रूप से सूअर का मांस पर आधारित है और जैतून के तेल का उपयोग करता है

Output:

> मेजर किन खाना भूम अध्य सागर में सामान शेतरों की तरह रोटी सबजियों और मास विशेश रूप से सुवर का मास पर आधारित है और जैतून के तेल का उप्योग करता है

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

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION

Output:

> He was in a fevered state of mind owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand or there would be trouble. It did not matter what he did. I know I'm just awful Jim I was so scared. Hurstwood walked the floor mentally arranging the chief points of his situation.

### whisper-large-v3-turbo-cpu × long-meeting-fixed

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION I NEVER KNOW YOU WAS SO BRAVE JIM SHE WENT ON COMFORTINGLY HE ALSO THOUGHT OF HIS MANAGERIAL POSITION A FAINT FETID SMELL CAME FROM HIM AND A THREAD OF GREEN LIQUID OOZED FROM HIS CRUSHED HEAD HOW WOULD THE PAPERS TALK ABOUT IT LOOK TONY THAT'S HIS POISON I SAID MANY LITTLE WRINKLES GATHERED BETWEEN HIS EYES AS HE CONTEMPLATED THIS AND HIS BROW MOISTENED I EXPLAINED TO ANTONIA HOW THIS MEANT THAT HE WAS TWENTY FOUR YEARS OLD THAT HE MUST HAVE BEEN THERE WHEN WHITE MEN FIRST CAME LEFT ON FROM BUFFALO AND INDIAN TIMES HE COULD ARRANGE THAT SATISFACTORILY FOR CARRIE WOULD BE GLAD TO WAIT IF NECESSARY

Output:

> He was in a fevered state of mind owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand or there would be trouble. It did not matter what he did. I know I'm just awful Jim I was so scared. Hurstwood walked the floor mentally arranging the chief points of his situation. I never know you was so brave Jim she went on comfortingly. He also thought of his managerial position. A faint fetid smell came from him and a thread of green liquid oozed from his crushed head. How would the papers talk about it? Look Tony that's his poison I said. Many little wrinkles gathered between his eyes as he contemplated this and his brow moistened. I explained to Antonia how this meant that he was twenty-four years old that he must have been there when white men first came left on from Buffalo in Indian times. He could arrange that satisfactorily for Carrie would be glad to wait if necessary.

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

> मेजरकेन खाना भूमध्य सागर में समान क्षेत्रों की तरह रोटी सब्जियों और मांस विशेष रूप से सूअर का मांस पर आधारित है और जैतून के तेल का उपयोग करता है

Output:

> मेजर कैन के खाने में आमतौर पर रोटी, सब्जी और मांस (विशेष रूप से सूअर का मांस) और जूट के तेल का उपयोग होता है।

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

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand, or there would be trouble. It did not matter what he did. I know I'm just awful, Jim. I was so scared. "Floor, mentally arrange the chief points of his situation."

### voxtral-cpu × long-meeting-fixed

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION I NEVER KNOW YOU WAS SO BRAVE JIM SHE WENT ON COMFORTINGLY HE ALSO THOUGHT OF HIS MANAGERIAL POSITION A FAINT FETID SMELL CAME FROM HIM AND A THREAD OF GREEN LIQUID OOZED FROM HIS CRUSHED HEAD HOW WOULD THE PAPERS TALK ABOUT IT LOOK TONY THAT'S HIS POISON I SAID MANY LITTLE WRINKLES GATHERED BETWEEN HIS EYES AS HE CONTEMPLATED THIS AND HIS BROW MOISTENED I EXPLAINED TO ANTONIA HOW THIS MEANT THAT HE WAS TWENTY FOUR YEARS OLD THAT HE MUST HAVE BEEN THERE WHEN WHITE MEN FIRST CAME LEFT ON FROM BUFFALO AND INDIAN TIMES HE COULD ARRANGE THAT SATISFACTORILY FOR CARRIE WOULD BE GLAD TO WAIT IF NECESSARY

Output:

> He was in a fevered state of mind, owing to the blight his wife's action threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand, or there would be trouble. It did not matter what he did. I know I'm just awful, Jim. I was so scared. "Floor mentally arranging the chief points of his situation. I never know you was so brave, Jim," she went on comfortingly. He also thought of his managerial position. A faint fetid smell came from him, and a thread of green liquid oozed from his crushed head. "How would the papers talk about it?" "Look, Tony, that's his poison," I said. Many little wrinkles gathered between his eyes. "I explained to Anthea how this meant he was twenty-four, that he must have been there when white men first came, left on from Buffalo Indian times. He could arrange that satisfactorily, for Carrie would wait if necessary."

### voxtral-cpu × long-meeting-sentence

Reference:

> HE WAS IN A FEVERED STATE OF MIND OWING TO THE BLIGHT HIS WIFE'S ACTION THREATENED TO CAST UPON HIS ENTIRE FUTURE I WHIRLED ROUND AND THERE ON ONE OF THOSE DRY GRAVEL BEDS WAS THE BIGGEST SNAKE I HAD EVER SEEN HE WOULD HAVE TO PAY HER THE MONEY WHICH SHE WOULD NOW REGULARLY DEMAND OR THERE WOULD BE TROUBLE IT DID NOT MATTER WHAT HE DID I KNOW I AM JUST AWFUL JIM I WAS SO SCARED HURSTWOOD WALKED THE FLOOR MENTALLY ARRANGING THE CHIEF POINTS OF HIS SITUATION I NEVER KNOW YOU WAS SO BRAVE JIM SHE WENT ON COMFORTINGLY HE ALSO THOUGHT OF HIS MANAGERIAL POSITION A FAINT FETID SMELL CAME FROM HIM AND A THREAD OF GREEN LIQUID OOZED FROM HIS CRUSHED HEAD HOW WOULD THE PAPERS TALK ABOUT IT LOOK TONY THAT'S HIS POISON I SAID MANY LITTLE WRINKLES GATHERED BETWEEN HIS EYES AS HE CONTEMPLATED THIS AND HIS BROW MOISTENED I EXPLAINED TO ANTONIA HOW THIS MEANT THAT HE WAS TWENTY FOUR YEARS OLD THAT HE MUST HAVE BEEN THERE WHEN WHITE MEN FIRST CAME LEFT ON FROM BUFFALO AND INDIAN TIMES HE COULD ARRANGE THAT SATISFACTORILY FOR CARRIE WOULD BE GLAD TO WAIT IF NECESSARY

Output:

> He was in a fevered state of mind, owing to the blight his wife threatened to cast upon his entire future. I whirled round and there on one of those dry gravel beds was the biggest snake I had ever seen. He would have to pay her the money which she would now regularly demand, or there would be trouble. It did not matter what he did. "Hurstwood walked the floor mentally arranging chief points of situation. I never know you so brave, Jim," she went on comfortingly. He also thought of his managerial position. A faint fetid smell came from him and a thread of green liquid oozed from his crushed head. "How would the papers talk about it?" "Look, Tony, that's poison," I said. Many little wrinkles gathered between his eyes as he contemplated this, and his brow moistened. I explained to Antonia that he was twenty-four years old, that he must have been there when white men first came, left on Buffalo Indian times. He could arrange that satisfactorily, for Carrie would be glad to wait if necessary.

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

Sentence-aware chunking did not meaningfully change WER on the fixed turn-boundary case for `voxtral-cpu`: 0.103 fixed versus 0.108 sentence-aware; RTF 0.992 versus 0.990.

This single licensed English fixture answers the scoped experiment; it does not justify a product-behavior change without the wider real-audio matrix.

## Hinglish gate

Automated WER/CER and script detection do not establish semantic or code-mix quality. The verdict needs a fluent human before release.
