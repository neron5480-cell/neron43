# Neron Audio Studio 3.0 · ComfyUI

Соберите мелодию, запишите DJ-сет, создайте песню по описанию или дайте ИИ продолжить свою запись. В [Full Studio](workflow/Neron_Audio_Studio_v3.0_Full_Studio.json) все инструменты уже подключены. Для первого прослушивания достаточно встроенного примера.

[Установка](#install) · [Рабочий стол](#desk) · [Модели](#models) · [Продолжение музыки](#continue) · [Сохранение](#save) · [English](#english)

<a id="install"></a>
## Установка и первый звук

1. Установите актуальную версию ComfyUI. Установить студию можно двумя способами.
   - **Через реестр ComfyUI (проще всего):** откройте **ComfyUI Manager → Custom Nodes Manager** (в Comfy Desktop он встроен), найдите **Neron Audio Studio** (издатель `neron`, Comfy Registry) → **Install** → перезапустите ComfyUI. Если открыть готовый процесс с нашими нодами, ComfyUI сам предложит доустановить недостающие — согласитесь и перезапустите.
   - **Вручную:** скачайте архив студии и распакуйте папку `Neron_Audio_Studio` в `ComfyUI/custom_nodes/`. Если скачали весь репозиторий с GitHub, скопируйте из него только эту папку. Проверьте путь: `ComfyUI/custom_nodes/Neron_Audio_Studio/__init__.py`.
2. В окружении Python, с которым работает ComfyUI, установите зависимости (обычно студия ставит недостающие `soundfile` и `imageio-ffmpeg` сама при запуске — этот шаг нужен, только если pip недоступен). Из папки `ComfyUI` выполните:

   ```sh
   python -m pip install -r custom_nodes/Neron_Audio_Studio/requirements.txt
   ```

   Для **Windows Portable** откройте терминал в папке `ComfyUI_windows_portable` и выполните вместо этого:

   ```powershell
   .\python_embeded\python.exe -m pip install -r .\ComfyUI\custom_nodes\Neron_Audio_Studio\requirements.txt
   ```

3. Полностью перезапустите ComfyUI и обновите страницу. Перетащите файл `workflow/Neron_Audio_Studio_v3.0_Full_Studio.json` из папки студии на холст.
4. На **Главном пульте** нажмите **▶ Играть**. Зазвучит пример. Попробуйте изменить ноту в **Музыка → Пианино** и послушайте ещё раз. Для этого не нужны модели, Queue или другие пакеты Neron.

<a id="desk"></a>
## Рабочий стол

| Что хотите сделать | С чего начать | Куда приходит звук |
|---|---|---|
| Собрать свой трек | **Музыка**: расставьте удары в «Барабанах», ноты баса, аккордов и соло — в «Пианино». В **Студии** настройте громкость каждой партии. | Главный пульт · `audio_1` |
| Сыграть своими звуками | Загрузите звуки в **Звук ×8**, разложите их в **Сэмплере**. | `audio_2` |
| Послушать запись или свести две песни | В двух загрузчиках выберите файлы для дек A и B **DJ-пульта**. Одна дека играет сама, две дают плавный переход. Для своего перехода запишите сет на DJ-пульте. | `audio_3` |
| Создать песню | В генераторе опишите идею, выберите язык, длительность и вариант с вокалом или без него. Нажмите **Создать песню**. | `audio_4` |
| Собрать клип | Добавьте ролики в **Видео ×24**. В **Видео-сэмплере** задайте порядок и переходы. | Главный пульт → **Готовый клип** |

**M** выключает канал, **S** оставляет только выбранные каналы. После первой генерации автоматически включается **S** у песни. Снимите его, чтобы добавить остальные партии. **Ещё дубль** даёт новый вариант песни, **Открыть в студии** переносит к Пульту.

**Танец по видео** — экран на рабочем столе. Наведите курсор на него, нажмите **Загрузить** и выберите короткий ролик. Шестерёнка закрепляет настройки. Ролик реагирует на музыку и в итоговый клип не попадает. Для экспорта добавьте его через **Видео ×24**.

В **Теме** меняется оформление. Кнопки **RU / EN** переключают язык интерфейса. **Справка** объясняет текущую ноду, **Сброс** возвращает её настройки. Дополнительные регуляторы находятся в **Эксперте**.

<a id="samples"></a>
## Свои звуки: сэмплы для барабанов и пианино

Барабаны и пианино умеют играть **любые ваши сэмплы**, не только встроенные. Модели и интернет для этого не нужны.

**Где лежит библиотека.** `input/Neron_Drums/<кит>/<папка>/` (в ComfyUI Desktop это `ComfyUI-Shared\input\Neron_Drums\`). Внутри кита **каждая папка — это отдельный инструмент (дорожка)**: например, встроенный кит `default` состоит из папок `KICKS`, `SNARES`, `CLAPS`, `HIHATS`, `OPEN HATS`, `PERC`, `TOMS`. Форматы файлов: **WAV, FLAC, OGG, MP3**. Можно класть готовые паки с вложенными папками — путь вроде `Packs/808/Kicks` тоже станет инструментом.

**Барабаны.** В ноде «Музыка» (вкладка 🥁 **Барабаны**) или в отдельной ноде «Барабаны»:

1. Нажмите **＋ ДОРОЖКА** → выберите папку со звуками (или «＋ новая папка с таким названием» — папка создастся в ките).
2. **ПАПКА ЗВУКОВ** откроет библиотеку в проводнике — положите туда свои файлы.
3. **⟳** перечитает папки (новые папки и файлы подхватываются и сами). В дорожке выберите нужный файл из папки, громкость и баланс — и расставляйте шаги. Звук барабанов играет как записан, без изменения высоты.

**Пианино.** В дорожке пианино откройте список инструментов: кроме встроенных синтезаторов там есть группа **«Сэмплы из папок»** — это все папки кита, в которых есть звуки. Положите, например, свои `PIANO`, `STRINGS`, `GUITAR`, `ORGAN` в `input/Neron_Drums/<кит>/` — они появятся в списке, и ноты будут играть вашим сэмплом с транспонированием по высоте. Если в папке несколько файлов, выберите нужный; **нота записи (root)** — та, которой записан сэмпл (если в имени файла есть нота, например `organ_A3.wav`, она подставится сама); галочка **«по длине»** обрезает сэмпл по длине ноты (выключена — сэмпл всегда звучит целиком).

**Свой кит.** Впишите новое имя в поле `kit_name` у ноды «Музыка» / «Барабаны» / «Пианино» (например, `my_kit`) — студия будет искать папки в `input/Neron_Drums/my_kit/`; можно указать и полный путь к папке. Встроенный кит `default` лежит внутри пакета, а ваши файлы для него кладите в `input/Neron_Drums/default/<папка>/` — папка из `input` главнее встроенной.

**Звук ×8** — ещё один способ: до 8 любых файлов в одной ноде, каждый становится своим каналом Пульта (или идёт в Сэмплер / пэды DJ).

<a id="standalone"></a>
## Автономные ноды: работают в любом процессе

Студия — не закрытая песочница: ноды используют **стандартные типы ComfyUI** (AUDIO, VIDEO, IMAGE, числа и строки), поэтому их можно подключать к любому процессу — своему или чужому, а не только к Full Studio. Музыкальным нодам модели не нужны.

| Нода | Стандартные входы | Стандартные выходы | Куда можно встроить |
|---|---|---|---|
| **Главный пульт** (`NeronMixer`) | `audio_1…audio_8` — **AUDIO** (LoadAudio, VAEDecodeAudio, любые ноды) или «Звук ×8»; `video` — **любой** видео-выход (LoadVideo, VHS, «Видео ×24») | **AUDIO**, **VIDEO**, `fps`, `bpm`, `saved_path` | свести чужие звуки и ролики; зациклить видео под музыку или музыку под видео |
| **Готовый клип** (`NeronAudioVideoCombine`) | `video` (любой), `images` — **IMAGE**, `audio` — **AUDIO** | `saved_path` | финальный mp4 из любого видео или кадров + чужой звук |
| **DJ-пульт** | `deck_a`, `deck_b` — **AUDIO**; `pad_sounds` — **AUDIO** или «Звук ×8» | **AUDIO**, `saved_path` | сведение двух любых треков, запись сета |
| **Поле** (`NeronArrange`) | `audio_1…audio_8` — **AUDIO**, видео — своё или «Видео ×24» | **AUDIO**, **VIDEO**, `fps`, `seconds` | монтаж клипов и звуковых дорожек |
| **Барабаны, Пианино, Музыка, Студия, Сэмплер, Генератор песен** | — (внутренний вход `sounds` — наш тип) | **AUDIO** (+ `bpm` / `seconds`) | бит, мелодия или песня как звуковая дорожка в H3, LTX, Animate и любом другом процессе |
| **Audio Loader** | файл (WAV/FLAC/OGG/MP3) | **AUDIO**, `seconds` | проиграть или обрезать любой файл в чужом графе |

Внутренние «кубики» для удобства используют собственные типы: `NERON_SOUNDS` («Звук ×8», «Музыка», «Песня» → Студия, Пульт, Сэмплер, пэды DJ) и `NERON_VIDEOS` («Видео ×24» → Видео-сэмплер, Пульт, Поле). Это только между нашими нодами; для стыковки с чужими процессами у всех этих нод есть стандартные выходы **AUDIO** / **VIDEO**.

<a id="models"></a>
## Какие модели скачать

Модели, Qwen, `llama-server` и CUDA-библиотеки скачиваются **автоматически** при первом запуске: нажмите **Создать песню**, **Придумать текст** или **Продолжить** — студия сама проверит папки, покажет проценты и продолжит работу, когда всё скачается. Если запустить процесс кнопкой Queue, проверка и загрузка тоже стартуют сами в фоне. Кнопка **Модели** внизу генератора осталась для ручной загрузки и докачки после обрыва. Общие компоненты скачиваются один раз.

| Режим | Для чего | Размер файлов |
|---|---|---:|
| **Быстро · Flash** — ACE Music V1 Flash | Создание песен и инструменталов | 6,92 ГБ |
| **Качество · XL** — ACE-Step 1.5 XL SFT, два кодировщика и VAE | Создание песен и кнопка «Продолжить» | 15,21 ГБ |
| **Qwen3.5-9B** и локальный `llama-server` | Текст и описание музыки по вашей идее | 5,68 ГБ + около 28 МБ |

Для полного комплекта выделите **около 28 ГБ** на диске плюс место для результатов. Это объём файлов, а не требование к видеопамяти. Для обычного сведения, монтажа и работы с сэмплами модели не нужны.

Установщик работает при локальном подключении к ComfyUI. Файлы загружаются с Hugging Face и GitHub и проверяются по SHA-256. В Windows x64 сервер для Qwen устанавливается автоматически. На других платформах положите совместимый `llama-server` с библиотеками в `Neron_Audio_Studio/runtime/`, затем снова нажмите **Модели**.

<details>
<summary>Ручная установка: имена файлов и папки внутри models/</summary>

| Папка | Файл |
|---|---|
| `checkpoints` | [ace_music_v1_flash_int8_convrot.safetensors](https://huggingface.co/Comfy-Org/ACE-Music-V1-Flash/tree/main/checkpoints) |
| `LLM` | [Qwen3.5-9B-Q4_K_M.gguf](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF) |
| `diffusion_models` | [acestep_v1.5_xl_sft_bf16.safetensors](https://huggingface.co/Comfy-Org/ACE-Step-1.5/tree/main/split_files/diffusion_models) |
| `text_encoders` | [qwen_0.6b_ace15.safetensors и qwen_1.7b_ace15.safetensors](https://huggingface.co/Comfy-Org/ACE-Step-1.5/tree/main/split_files/text_encoders) |
| `vae` | [ace_1.5_vae.safetensors](https://huggingface.co/Comfy-Org/ACE-Step-1.5/tree/main/split_files/vae) |

Используйте каталог моделей вашей установки ComfyUI. После ручного копирования перезапустите сервер. [Сборки llama.cpp](https://github.com/ggml-org/llama.cpp/releases).
</details>

<a id="continue"></a>
## Как продолжить свою музыку

1. Установите **Качество · XL**. Для создания песен потом можно вернуться к Flash.
2. На Главном пульте оставьте слышимыми нужные дорожки. Например, загрузите гитарную запись на деку A, оставьте B пустой и включите **S** на канале DJ. Проверьте звучание кнопкой **Играть**.
3. Укажите BPM записи. Нажмите **Продолжить**. XL использует до 24 последних секунд сведённого звука как образец тембра и музыкальной фразы. Длина по умолчанию — 8 тактов; в **Эксперте** доступны 4, 8 и 16 тактов. Расчёт ведётся в размере 4/4.
4. Нажмите **▶ Переход**, чтобы услышать стык. **Ещё** допишет полученный файл. **Продолжить** создаст другой вариант от текущего микса.

Каждый вариант сохраняется отдельно вместе с исходным началом. Короткие мотивы могут повторяться, а тембр и ритм — меняться.

<a id="save"></a>
## Монтаж и сохранение

В Главном пульте откройте **Эксперт → ✂ Монтаж**. Щёлкните по волне и нажмите **Разрезать**. Тяните середину фрагмента, чтобы передвинуть его, или край, чтобы обрезать. Для точной правки задайте начало, длину, громкость и затухание. **Исходник** восстановит дорожку, **Готово** скроет инструменты. После замены файла на том же входе проверьте границы фрагментов.

| Результат | Где найти в ComfyUI |
|---|---|
| **Сохр. WAV** на Главном пульте | `output/Neron_Mixes/` |
| **Сохр. видео** с выбранными роликами | `output/Neron_Videos/` |
| Песни и продолжения | `output/audio/NeronSong_*.flac` и `output/audio/Neron_Continue_*.flac` |
| Свои наборы сэмплов | `input/Neron_Drums/имя_набора/группа/` |
| Ролики для экрана «Танец» | `input/Neron_Dancers/` |

**Длина ролика и длина звука.** На Главном пульте под выбором видео две галочки: **ПО ДЛИНЕ ВИДЕО** (включена сразу) — музыка подстраивается под ролик: короткая повторяется, длинная обрезается и мягко затихает. **ПО ДЛИНЕ ЗВУКА** — наоборот: музыка не обрезается, а ролик (или готовый монтаж) зацикливается, пока не кончится звук. Режим работает в прослушивании, в **СОХР. ВИДЕО** и при запуске через **Queue** (готовый клип).

**Queue** запускает активные выходы всей схемы. Без роликов видеовыход пропускается. Для разных версий WAV задавайте разные имена: файл с прежним именем может быть заменён. Сохраните и сам workflow в ComfyUI, чтобы вернуться к монтажу. При переносе проекта скопируйте также файлы, на которые он ссылается.

### Если что-то не работает

- **Нет звука:** проверьте M и S на Главном пульте и в Студии. Для DJ выберите файл хотя бы на одной деке.
- **Загрузка прервалась:** проверьте свободное место, выберите тот же режим и снова нажмите **Модели**. Оставьте файл `.part` на месте для докачки.
- **Нет нод или кнопок:** проверьте, что нет второго уровня `Neron_Audio_Studio/Neron_Audio_Studio`, обновите ComfyUI и его интерфейс, перезапустите сервер и обновите страницу с очисткой кэша.
- **Не хватает видеопамяти:** закройте другие задачи на GPU, уменьшите длительность песни или выберите Flash для генерации песни. Продолжение требует XL.

<a id="english"></a>
## English

**Setup.** Install from the **ComfyUI Registry**: open **ComfyUI Manager → Custom Nodes Manager** (built into Comfy Desktop), find **Neron Audio Studio** (publisher `neron`) → **Install** → restart ComfyUI. Opening a supplied workflow with our nodes, ComfyUI also offers to install the missing ones. Or copy `Neron_Audio_Studio` into `ComfyUI/custom_nodes/` manually. Missing `soundfile` and `imageio-ffmpeg` are installed automatically on start; `requirements.txt` is there for manual install if pip is unavailable (see [commands above](#install)). Restart ComfyUI, refresh the page and drag [Full Studio](workflow/Neron_Audio_Studio_v3.0_Full_Studio.json) onto the canvas. Press **Play** on the main mixer. The demo works without models or other Neron packages. Use **EN** for English controls and **Help** for instructions on each node.

**Mixer inputs.** Music → Studio feeds `audio_1`, the sampler feeds `audio_2`, the two audio loaders feed DJ → `audio_3`, and Song Generator feeds `audio_4`. **M** mutes a channel. **S** solos it. The first generated song is soloed automatically. Turn S off to hear the other tracks. For video, use Video ×24 → Video Sampler → Main Mixer → Video Output. Dance Clip is a separate preview; hover for controls.

**Standalone nodes: work in any workflow.** The studio is not a closed sandbox: its nodes use **standard ComfyUI types** (AUDIO, VIDEO, IMAGE, numbers and strings), so they can be plugged into any workflow — yours or someone else's, not only Full Studio. Musical nodes need no models.

- **Main Mixer (`NeronMixer`)** — `audio_1…audio_8` accept standard **AUDIO** (LoadAudio, VAEDecodeAudio, any nodes) or Sound ×8; `video` is `"*"` — **any** video output (LoadVideo, VHS, Video ×24). Outputs: **AUDIO**, **VIDEO**, `fps`, `bpm`, `saved_path`. Mix other people's sounds and clips; loop a clip to the music or the music to the clip.
- **Video output (`NeronAudioVideoCombine`)** — `video` (any), `images` (**IMAGE**), `audio` (**AUDIO**); output `saved_path`. Final mp4 from any video or frames + any sound.
- **DJ Pult** — `deck_a` / `deck_b` (**AUDIO**), `pad_sounds` (**AUDIO** or Sound ×8); outputs **AUDIO**, `saved_path`. Blend any two tracks, record a set.
- **Field (`NeronArrange`)** — `audio_1…audio_8` (**AUDIO**), video from Video ×24; outputs **AUDIO**, **VIDEO**, `fps`, `seconds`. Clip and audio-track editing.
- **Drums, Piano, Music, Studio, Sampler, Song Generator** — output standard **AUDIO** (+ `bpm` / `seconds`): a beat, melody or generated song can feed H3, LTX, Animate or any other pipeline as a soundtrack.
- **Audio Loader** — reads WAV/FLAC/OGG/MP3 and outputs **AUDIO** + `seconds`.

The internal cubes use our own types — `NERON_SOUNDS` (Sound ×8, Music, Song → Studio, Mixer, Sampler, DJ pads) and `NERON_VIDEOS` (Video ×24 → Video Sampler, Mixer, Field) — only between our nodes; for external workflows every such node also has a standard **AUDIO** / **VIDEO** output.

**Your own sounds: samples for drums and piano.** Drums and piano can play **any of your samples** — no models or internet needed. The library lives in `input/Neron_Drums/<kit>/<folder>/` (in ComfyUI Desktop: `ComfyUI-Shared\input\Neron_Drums\`). Inside a kit, **every folder is an instrument (track)**: the built-in `default` kit has `KICKS`, `SNARES`, `CLAPS`, `HIHATS`, `OPEN HATS`, `PERC`, `TOMS`. Supported files: **WAV, FLAC, OGG, MP3**; nested pack folders such as `Packs/808/Kicks` work too. **Drums:** in Music → 🥁 Drums (or the Drum Machine node) press **＋ TRACK** and pick a folder (or “＋ new folder with this name”), press **SOUND FOLDER** to open the library in Explorer and drop your files in, then **⟳** re-reads the folders (new folders and files are also picked up automatically); each track has its own file, volume and pan, and drum samples play at their original pitch. **Piano:** the instrument list of a track has a **“Samples from folders”** group — every kit folder with sounds appears there. Put your own `PIANO`, `STRINGS`, `GUITAR`, `ORGAN` folders into `input/Neron_Drums/<kit>/` and notes will play your sample pitched across the keyboard: choose the file, the **root** note the sample is recorded at (auto-detected from names like `organ_A3.wav`) and **by length** to trim the sample to the note length (off = the sample always plays in full). **Custom kit:** type a new name into the `kit_name` field of the Music / Drums / Piano node (e.g. `my_kit`) — folders are read from `input/Neron_Drums/my_kit/` (an absolute path also works). Your files for the default kit go to `input/Neron_Drums/default/<folder>/` — the `input` copy wins over the built-in one.

**Models.** Models download **automatically** on first use: press **Create Song**, **Write lyrics** or **Continue** — the studio checks the folders, shows the progress and carries on when the download is done. Running the workflow with Queue also starts the check and download in the background. The **Models** button in the Song Generator is kept for manual download and resuming interrupted downloads. Flash uses 6.92 GB, XL uses 15.21 GB, and the shared Qwen assistant uses 5.68 GB plus its runtime. Allow about 28 GB for all components. Use a local ComfyUI connection. Downloads from Hugging Face and GitHub are SHA-256 checked. Click Models again to resume interrupted downloads. Windows x64 installs `llama-server` automatically. On other platforms, install a compatible executable and its libraries in `Neron_Audio_Studio/runtime/` first.

**Create or extend.** Enter an idea, choose vocals or instrumental, set the duration and click **Create Song**. For an extension, install XL, audition the desired mix, set BPM and click **Continue**. XL uses up to the last 24 seconds as a reference. Choose 4, 8 or 16 bars in 4/4 under Expert. **Transition** previews the join. **More** extends that take; **Continue** starts again from the mix. Short phrases can recur. Songs and extensions are saved as FLAC in `output/audio/`.

**Edit and export.** Open **Expert → Edit clips**, click the waveform and split. Drag a clip to move it or its edges to trim. Save the workflow to retain edits and keep the source files. Save WAV writes to `output/Neron_Mixes/`; Save Video writes to `output/Neron_Videos/`. Use different filenames to keep each mix.

**Clip length vs sound length.** On the Main Mixer, under the video selector, there are two checkboxes: **FIT TO VIDEO** (on by default) — the music matches the clip: short loops repeat, long tracks are cut and fade out; **FIT TO SOUND** — the opposite: the music is not cut, and the clip (or the whole edit) loops until the sound ends. The mode works in playback, in **SAVE VIDEO** and with **Queue** (the final clip). Queue runs all active outputs.

---

## Лицензия и атрибуция / License & Attribution

Код пакета распространяется по лицензии **Neron ComfyUI Nodes — Non-Commercial License** (полный текст — в файле [LICENSE](LICENSE)):

- **Только личное некоммерческое использование.** Коммерческое использование, платные продукты и сборки, платные курсы и подписки, платные облачные GPU-сервисы и боты, монетизированные платформы — только по отдельной коммерческой лицензии автора.
- **Обязательная атрибуция.** В любых копиях, форках и сборках должны сохраняться уведомление об авторских правах, имя автора **neron43** и ссылка на оригинальный репозиторий: https://github.com/neron5480-cell/neron43 (этот пакет: https://github.com/neron5480-cell/neron43/tree/main/Neron_Audio_Studio).
- **Запрет ребрендинга и перелицензирования.** Нельзя убирать или заменять бренд «Neron», переименовывать пакет/ноды под другой бренд, перелицензировать код (в т.ч. под MIT, Apache-2.0, GPL) или выдавать его за свою работу без письменного разрешения автора.

The package code is licensed under the **Neron ComfyUI Nodes — Non-Commercial License** (full text: [LICENSE](LICENSE)):

- **Personal, non-commercial use only.** Commercial use, paid products and bundles, paid courses and subscriptions, paid cloud GPU services and bots, monetized platforms require a separate commercial license from the author.
- **Mandatory attribution.** All copies, forks and bundles must keep the copyright notice, the author name **neron43** and a working link to the original repository: https://github.com/neron5480-cell/neron43 (this package: https://github.com/neron5480-cell/neron43/tree/main/Neron_Audio_Studio).
- **No rebranding, no relicensing.** You may not remove or replace the “Neron” branding, rename the package/nodes to another brand, relicense the code (including under MIT, Apache-2.0 or GPL), or present it as your own work without written permission from the author.

Author: **Roman (neron43)** · GitHub: https://github.com/neron5480-cell · Civitai: https://civitai.com/user/neron43

Model weights, ComfyUI and third-party libraries are **not** part of the package code and remain under their own licenses.
