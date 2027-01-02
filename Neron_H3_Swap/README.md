# 🎭 Neron H3 Замена героя / Hero Swap

> **⚠ ОТКАЗ ОТ ОТВЕТСТВЕННОСТИ. АВТОР НЕ НЕСЁТ ОТВЕТСТВЕННОСТИ ЗА ИСПОЛЬЗОВАНИЕ ЭТОГО ИНСТРУМЕНТА И ЗА СОЗДАННЫЙ С ЕГО
> ПОМОЩЬЮ КОНТЕНТ — В ТОМ ЧИСЛЕ ФЕЙКИ, ПОДМЕНУ ЛИЧНОСТИ И ЭРОТИЧЕСКИЙ КОНТЕНТ. ЭТО ТОЛЬКО ИНСТРУМЕНТ. ВСЯ
> ОТВЕТСТВЕННОСТЬ — НА ПОЛЬЗОВАТЕЛЕ. ИСПОЛЬЗУЙТЕ ТОЛЬКО С СОГЛАСИЯ ЛЮДЕЙ НА ФОТО И В ВИДЕО И В РАМКАХ ЗАКОНА.**
>
> **⚠ DISCLAIMER. THE AUTHOR IS NOT RESPONSIBLE FOR HOW THIS TOOL IS USED OR FOR CONTENT MADE WITH IT, INCLUDING
> DEEPFAKES, IDENTITY SUBSTITUTION AND EROTIC CONTENT. IT IS ONLY A TOOL. ALL RESPONSIBILITY LIES WITH THE USER. USE IT
> ONLY WITH THE CONSENT OF THE PEOPLE IN THE PHOTO AND VIDEO AND WITHIN THE LAW.**

> Тестовая версия — ждём ваших отзывов. / Test version — your feedback is welcome.

## 🇷🇺 Русский

**Что делает.** Меняет человека в клипе на человека с фото. Движение, камера, свет и звук — из клипа.
- **🧍 весь облик** — внешность и одежда с фото, поза и движение из клипа.
- **🙂 лицо и причёска** — голова с фото (с волосами); тело и одежда — из клипа.
- **👤 только лицо** — лицо с фото; причёска, тело и одежда — из клипа.

**Как пользоваться** (процесс `workflows/Neron_H3_Swap.json`)
1. **Load Video** — клип. Любая частота кадров: нода переводит в 24 к/с без изменения скорости.
2. **Load Image** — фото: лицо хорошо видно, ровный свет; для «весь облик» — в полный рост.
3. На ноде: кого менять, что менять, качество, длина. **Run.**
4. Окно **«Маска»**: слева — кого нашла нода (оранжевым), справа — что получила модель (размытый образец).

**Время** (RTX 5070 Ti 16 ГБ, 5 с клипа): 480p — 5–7 мин. 768p — заметно дольше, резче. Порядок работы: проба на 480p →
понравился сид (⚙ «управление после генерации» = fixed) → тот же сид на 768p.
Проверено 25.12.2026 (ComfyUI 0.50, RTX 5070 Ti 16 ГБ): 3 с клипа (73 кадра) 480×864 — всего 3–4 мин
(«весь кадр» — 189 с, «лицо и причёска» — 253 с), из них генерация ~96–98 с; звук клипа — оригинал.

**Настройки процесса `workflows/Neron_H3_Swap.json`:**
- **Весь облик → 🎬 фон одним слоем**. Для движущегося окружения выбери «Эксперт → Рисовать → 🎯 только человека». Новая нода и «Сброс» сохраняют прежнее «🤖 авто → только человека». Режимы лица и причёски работают с обычной вклейкой;
- **точная вклейка по альфе = вкл**, **причёска под фото = вкл** (режим «лицо и причёска»);
- **быстрое внимание = выкл** — чище, время почти то же;
- **сила размытия = 0.5**; **запас маски = 0 (авто)**: голова и лицо — 1 пикс., весь облик — 25.

**Панель** — часы, язык RU/EN, кнопка «⚙ Эксперт», этап и прогресс. В режиме «весь облик» с точной вклейкой BiRefNet нода сглаживает переход вокруг прежней фигуры. При подвижной камере OpenCV совмещает соседние кадры; без него остаётся локальная коррекция цвета. Настройка «Мягкий край» влияет на ширину перехода. На смене плана и при сильном параллаксе возможны остаточные артефакты.

**⚙ Эксперт — настройки**

**Рисовать → 🎬 фон одним слоем.** Для «весь облик», когда в кадре один человек и неподвижное окружение. Камера может двигаться. Нода собирает одну панораму на весь план и накладывает на неё новую фигуру. Вверху остаётся полоса оригинала, если она всегда свободна от героя. Фон может отличаться от оригинала, движущиеся объекты и тени могут застыть. Нужны BiRefNet, OpenCV, SciPy, «Сохранять фон» и «Вклейка по альфе». Если совмещение не удалось, в отчёте будет указана обычная вклейка.

**Рисовать → 🎥 единый фон — тест.** Для «весь облик» на одном непрерывном плане. Нужны BiRefNet, OpenCV и SciPy, включённые «Сохранять фон» и «Вклейка по альфе». Нода совмещает видимые участки фона за весь клип и переносит их обратно с учётом движения камеры. Где фон всегда закрыт, используются данные H3. Возможны смещения линий, тени и следы движущихся объектов. Если камера не отслеживается, включается прежняя вклейка. Проверь отчёт ноды. «Авто» не изменено.
- **Сила размытия (0.4–1.0).** Насколько размыт оригинал в образце. 0.5 — норма; 1.0 — ещё больше от фото; 0.4 —
  смесь оригинала и фото. На крупном плане — не ниже 0.5.
- **Рисовать.** 🎯 только человека — вокруг остаются настоящие пиксели клипа (рекомендуется). 🖼 весь кадр — модель
  рисует кадр целиком: краёв нет, но фон, субтитры и детали перерисовываются заново и в движении могут плавать.
- **Маттинг краёв (BiRefNet).** Маленькая сеть для точных краёв (модель в `models/background_removal`). Вырезает
  фото с мягкой альфой по волосам; при вклейке считает alpha старого героя (на кадре донора) и нового (на
  сгенерированном кадре) — новый герой вклеивается попиксельно, старые волосы/контур донора зачищаются. 🤖 авто —
  `BiRefNet-matting.safetensors` или `birefnet.safetensors`, что лежит. Нет модели — старый способ (SAM3 + перо).
- **Точная вклейка по альфе** (вкл). Вклейка по alpha-карте BiRefNet вместо полосы пера вокруг маски SAM3.
- **Причёска под фото** (вкл, «лицо и причёска»). Силуэт волос с фото (SAM3 «hair») переносится на голову донора по
  5 точкам лица (YuNet) в каждом кадре; зона генерации расширяется — длинные/пышные волосы с фото не обрезаются по
  маске донора. Выкл — маска по волосам донора (как раньше).
- **Быстрое внимание INT8.** Вкл — легче для памяти, но бывают огрехи и возврат к оригиналу.
- **Запас маски.** Больше — модели свободнее (пышная причёска, банты); меньше — ближе к клипу.
- **Точные края** (вкл, старый путь без маттинга). После генерации SAM находит нового человека и вклеивает только его;
  фон вокруг — пиксели клипа.
- **Качество фото-образца.** match — быстрее; max — лицо узнаётся лучше, медленнее.
- **Входы width / height.** Кадр не больше width × height, форма — как у клипа; «качество» отключается.

**Подгонка под фото и клип.** Одной настройки на все фото и видео нет. Сравнивайте на одном сиде (fixed).

| Что видно | Что поменять |
|---|---|
| ореол вокруг фигуры на неподвижном фоне | рисовать = 🎬 фон одним слоем; включить сохранение фона и вклейку по альфе |
| лицо «подмешивается», мелкие огрехи | быстрое внимание = выкл; сила размытия 0.5+ |
| «только лицо» берёт с фото причёску и одежду | рисовать = 🎯 только человека |
| волосы с фото срезаны («лицо и причёска») | причёска под фото = вкл; запас маски 10–25 |
| подбородок или шея не на месте | сообщите: правится в самой ноде |

**Как устроено**
1. **SAM 3.1** (родные ноды SAM3) находит человека в первом кадре и ведёт маску по клипу; потерянные кадры находит
   заново. Голова, волосы и лицо ищутся на каждом кадре. Подбородок продлевается вниз (SAM обрезает его).
2. **BiRefNet-маттинг** (родные ноды ComfyUI). Фото — мягкая альфа по волосам; кадры донора и результат — alpha
   старого и нового героя (~0.5 с/кадр на GPU, 124 кадра ≈ 27 с). По ней — точная вклейка и зачистка старых волос.
   Запас маски нужен для генерации. При вклейке фон подменяется у исходного силуэта, а новый герой накладывается по мягкой альфе. В режиме «только лицо» используется маска лица SAM3 с мягким краем.
3. **Причёска под фото** («лицо и причёска»): SAM3 «hair» на фото + YuNet (5 точек лица) → силуэт волос в
   координатах кадра (similarity по кадрам, пропуски интерполируются, дрожание сглаживается).
4. **Размытие образца.** Человек (или голова, лицо) в клипе размывается: черт оригинала модель не видит, свет, цвета и
   движение остаются. Сила подстраивается под крупность плана на каждом кадре. Чёрный, серый силуэт и скелет позы
   модель копирует буквально — поэтому размытие.
5. **Фото** — человек вырезается на ровный серый фон (мягкая альфа BiRefNet): фон фото не попадает в кадр.
6. **MiniMax H3 Ref2VA**: размытый клип — `<Video 1>`, фото — `<Picture 1>`, звук клипа — образец (губы ложатся на звук).
7. **LoRA Character Swap V1.5** + турбо-LoRA: 8 шагов, `er_sde` / `normal`, CFG 1.
8. **Сборка.** «Только человека»: новый герой вклеивается по alpha нового героя поверх сгенерированного фона в зоне
   исходного силуэта с мягким краем, вне зоны — настоящие пиксели клипа, при неподвижной камере — чистый фон,
   собранный из клипа. «Весь кадр»: модель рисует кадр целиком.
9. **Звук** — оригинал клипа, байт в байт (или звук H3 — на выбор).

Память — по очереди: BiRefNet → выгрузка → SAM → выгрузка → текст → выгрузка → модель → выгрузка → VAE → BiRefNet →
выгрузка. Клип читается только на нужную длину.

**Модели** — кнопка **«📥 Модели»** на ноде; качает только недостающее, с докачкой:
- `minimax_h3_ref2va_pruned_int8_convrot.safetensors` — H3 **Ref2VA** (отдельный файл, не `fl2va` от H3 Story / Engine);
- текстовый энкодер, VAE видео и звука — общие с нодами H3;
- `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` — турбо-LoRA;
- `h3_character_swap_v1.5.safetensors` — LoRA замены (Akatz Labs, MiniMax H3 Community License; со страницы автора);
- `sam3.1_multiplex_fp16.safetensors` — SAM 3.1;
- `BiRefNet-matting.safetensors` (или `birefnet.safetensors`) — BiRefNet-маттинг краёв (`models/background_removal`);

**Ограничения**
- До 60 с. Свыше 15 с — фрагментами с перекрытием. На стыках возможна смена внешности.
- При сборке фрагментов и обработке Clarity буферы от 2 ГиБ используют временные файлы. Минута 1344×768 при 24 кадрах/с занимает 16,6 ГиБ на буфер. Для исходника и обработанной копии понадобится около 33,2 ГиБ плюс запас на системном диске. Система может держать страницы файлов в ОЗУ. Временный файл освобождается после удаления последней ссылки, в том числе из кэша графа.
- «Эксперт → Генерация»: перекрытие 5–39 кадров (по умолчанию 22). Видео и звук плавно сводятся на общей части.
- «Кэш масок» включён. Для одинаковых кадров повторно используются только независимые результаты поиска SAM3 и маттинга донора. Трекинг, уточнение по соседним кадрам и обработка нового героя идут на всей последовательности. Чтобы сравнить с прежним режимом, отключи кэш и автоперекрытие.
- «Автоперекрытие» выключено по умолчанию. Оно сокращает перекрытие, когда это убирает целый блок (38 с: 22 → 11 кадров, 9 → 8 блоков). Стыки могут стать заметнее. Время до конца оценивается по полностью рассчитанным блокам.
- «После сбоя → Авто»: для файла Load Video длиннее 15 с снова запусти граф с тем же видео, фото и настройками. Сид прерванного расчёта восстанавливается даже при `randomize`. «Заново» игнорирует предыдущие блоки; для продолжения переключись обратно на «Авто». «Выкл» отключает чтение и запись блоков.
- До сборки видео локальные копии кадров и звука хранятся в `ComfyUI/user/__neron_h3_swap` (дополнительно около 5,2 ГиБ для 38 с 480×864 с перекрытием 22). После успешной сборки они удаляются **до** запуска следующей ноды Save Video. После прерывания ненужные копии можно удалить вручную при остановленном расчёте. Для уже прерванных запусков прежней версии копий нет.
- «✨ Студия» хранит последний ролик Swap до следующей генерации, освобождения кадров или перезапуска. Открой кадр в ленте, настрой карточки, сравни до/после и нажми «Сохранить видео» для передачи в Save Video без повторного запуска H3. Для правок нужен установленный рядом `neron-h3-full-pipeline` с Clarity. Обычное сохранение при запуске графа остаётся включённым.
- Для клипов длиннее 15 с включён быстрый просмотр всего ролика (длинная сторона до 640 px, без RAFT). Сними галочку для точной проверки. «Проверить концовку» обрабатывает последние 4 с с учётом соседних кадров. Сохранение использует полный размер и выбранные настройки.
- В разделе «Главное» доступны пожелание, формат клипа, пресеты и свой размер (шаг 32 px). При смене формата кадр обрезается по центру. Ручной размер не ограничен площадью 1344×768: следи за расходом ОЗУ и видеопамяти.
- Пара в кадре — два прогона: «⬅ левый» с фото 1, затем результат — «➡ правый» с фото 2.
- Быстрые движения, профиль, руки перед лицом — возможны огрехи.
- 768p и длинные клипы тяжелы для 16 ГБ.

**Нужно:** свежий ComfyUI с поддержкой MiniMax H3 и SAM3.

**Благодарности.** Идея процесса и LoRA замены — [Akatz Labs](https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA)
(«H3 Character Swap»). Их код (H3 Relay, GPL-3) не копировался: механизм написан на родных нодах ComfyUI.

---

## 🇬🇧 English

**What it does.** Replaces the person in a clip with the person from a photo. Motion, camera, light and sound come from
the clip.
- **🧍 whole look** — appearance and clothing from the photo, pose and motion from the clip.
- **🙂 face & hair** — the head from the photo (with hair); body and clothes from the clip.
- **👤 face only** — the face from the photo; hair, body and clothes from the clip.

**How to use** (workflow `workflows/Neron_H3_Swap.json`)
1. **Load Video** — the clip. Any frame rate: the node converts to 24 fps without changing the speed.
2. **Load Image** — the photo: face clearly visible, even light; full body for «whole look».
3. On the node: who, what, quality, length. **Run.**
4. The **«Mask»** window: left — who was found (orange), right — what the model got (the blurred reference).

**Time** (RTX 5070 Ti 16 GB, 5 s clip): 480p — 5–7 min. 768p — noticeably longer, sharper. Workflow: try at 480p → keep
the seed you like (⚙ «control after generate» = fixed) → the same seed at 768p.
Checked on 2026-12-25 (ComfyUI 0.50, RTX 5070 Ti 16 GB): a 3 s clip (73 frames) at 480×864 — 3–4 min in total
(«whole frame» — 189 s, «face & hair» — 253 s), generation ~96–98 s; the clip's sound stays original.

**Settings in `workflows/Neron_H3_Swap.json`:**
- **Whole look → 🎬 single background layer**. For moving backgrounds use Expert → Draw → 🎯 Person only. New nodes and Reset retain Auto → Person only. Face and hair modes use regular compositing;
- **precise alpha paste = on**, **hair fit = on** («face & hair» mode);
- **fast attention = off** — cleaner, about the same time;
- **blur strength = 0.5**; **mask margin = 0 (auto)**: head and face — 1 px, whole look — 25.

**Panel:** timer, RU/EN, Expert, stage and progress. In whole look mode with precise BiRefNet compositing, the node blends the background around the original silhouette. For moving cameras, OpenCV aligns nearby frames. Without OpenCV, local color correction still works. Feather controls the transition width. Cuts and strong parallax may leave visible seams.

**⚙ Expert — settings**

**Draw → 🎬 single background layer.** Whole look, one subject in a static environment. Camera motion is supported. The node projects one mosaic across the shot and composites the new subject onto it. A clear strip above the action is preserved where available. Background details may change and other moving objects or shadows can freeze. Requires BiRefNet, OpenCV, SciPy, Keep background and Alpha paste. The report indicates fallback to regular compositing if tracking fails.

**Draw → 🎥 shared background (test).** For whole look in a single continuous shot. Requires BiRefNet, OpenCV, SciPy, Keep background and Alpha paste. The node aligns visible background regions across the clip and projects the mosaic back into each frame. H3 supplies areas that stay hidden. Lines, shadows and moving objects may show artifacts. Failed tracking falls back to regular compositing; check the node report. Auto is unchanged.
- **Blur strength (0.4–1.0).** How blurred the original is in the reference. 0.5 — normal; 1.0 — even more from the
  photo; 0.4 — a mix of original and photo. On a close-up keep 0.5+.
- **Draw.** 🎯 person only — real clip pixels stay around (recommended). 🖼 whole frame — the model paints the full
  frame: no edges, but background, captions and details are all re-painted and may drift in motion.
- **Edge matting (BiRefNet).** A small net for precise edges (model in `models/background_removal`). Soft-alpha photo
  cutout by hair; at compositing it computes the old-person alpha (donor frame) and the new-person alpha (generated
  frame) — the new hero is pasted pixel by pixel, old hair/outline of the donor is cleaned. auto — `BiRefNet-matting`
  or `birefnet`, whatever is present. No model — the old way (SAM3 + feather).
- **Precise alpha paste** (on). Paste by the BiRefNet alpha map instead of a feather band around the SAM3 mask.
- **Hair fit** (on, «face & hair»). The photo's hair silhouette (SAM3 «hair») is projected onto the donor's head by 5
  face points (YuNet) on every frame; the generation mask is expanded — long/big hair from the photo is not cut by
  the donor's mask. Off — the donor-hair mask (the old way).
- **Fast attention INT8.** On — lighter on memory, but glitches and drifting back to the original happen.
- **Mask margin.** More — more room for the model (big hair, bows); less — closer to the clip.
- **Tight edges** (on, the old path without matting). After generation SAM finds the new person and only they are pasted
  in; the background around is the clip's pixels.
- **Photo quality.** match — faster; max — better likeness, slower.
- **width / height inputs.** The frame fits inside width × height with the clip's shape; «quality» is ignored.

**Fitting your photo and clip.** No single setting fits every photo and video. Compare on one seed (fixed).

| What you see | What to change |
|---|---|
| halo on a static background | select 🎬 single background layer; enable Keep background and Alpha paste |
| the face «blends», small glitches | fast attention = off; blur strength 0.5+ |
| «face only» takes the hair and clothes from the photo | draw = 🎯 person only |
| the photo's hair is cut («face & hair») | hair fit = on; mask margin 10–25 |
| the chin or neck is off | report it: it is tuned inside the node |

**How it works**
1. **SAM 3.1** (native SAM3 nodes) finds the person in the first frame and tracks the mask; lost frames are found again.
   Head, hair and face are searched on every frame. The chin is extended down (SAM cuts it).
2. **BiRefNet matting** (native ComfyUI nodes). Soft alpha on the photo by hair; old-person and new-person alpha on the
   donor and result frames (~0.5 s/frame on GPU, 124 frames ≈ 27 s). Used for the precise paste and old-hair cleanup.
   The margin guides generation. Background repair follows the original silhouette; the new subject uses a soft alpha. Face-only mode uses a feathered SAM3 face mask.
3. **Hair fit** («face & hair»): SAM3 «hair» on the photo + YuNet (5 face points) → hair silhouette in frame
   coordinates (per-frame similarity, gaps interpolated, jitter smoothed).
4. **Reference blur.** The person (or head, face) in the clip is blurred: the model cannot see the original's features,
   while light, colors and motion stay. The strength follows the shot size on every frame. Black or gray silhouettes and
   a pose skeleton are copied literally by the model — hence the blur.
5. **Photo** — the person is cut out onto flat gray (BiRefNet soft alpha): the photo's background does not get into the frame.
6. **MiniMax H3 Ref2VA**: the blurred clip — `<Video 1>`, the photo — `<Picture 1>`, the clip's sound — a reference (lips
   follow the sound).
7. **Character Swap V1.5 LoRA** + turbo LoRA: 8 steps, `er_sde` / `normal`, CFG 1.
8. **Compositing.** «Person only»: the new hero is pasted by the new-person alpha over the generated background in the
   original silhouette with feathered edges. Outside it the clip is preserved; with a still camera a clean background is
   assembled from the clip. «Whole frame»: the model paints the full frame.
9. **Sound** — the clip's original, byte for byte (or H3's sound — your choice).

Memory goes in turns: BiRefNet → unload → SAM → unload → text → unload → model → unload → VAE → BiRefNet → unload.
Only the needed length of the clip is read.

**Models** — the **«📥 Models»** button on the node; downloads only what is missing, with resume:
- `minimax_h3_ref2va_pruned_int8_convrot.safetensors` — H3 **Ref2VA** (a separate file, not the `fl2va` of H3 Story / Engine);
- the text encoder, video and audio VAEs — shared with the H3 nodes;
- `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` — turbo LoRA;
- `h3_character_swap_v1.5.safetensors` — swap LoRA (Akatz Labs, MiniMax H3 Community License; from the author's page);
- `sam3.1_multiplex_fp16.safetensors` — SAM 3.1;
- `BiRefNet-matting.safetensors` (or `birefnet.safetensors`) — BiRefNet edge matting (`models/background_removal`);

**Limits**
- Up to 60 s. Over 15 s: overlapping segments. Appearance may change at joins.
- Segment assembly and Clarity use temporary file mappings for buffers of 2 GiB or more. At 1344×768 and 24 fps, allow 16.6 GiB per minute per buffer, plus free space. The OS may cache pages in RAM. Files are released when the last tensor reference is gone, including graph caches.
- Expert → Generation: overlap 5–39 frames (default 22), with video and audio crossfades.
- Mask reuse is on for identical source frames. Tracking and generated subject matting still use every frame. Optional auto overlap can reduce segment count at the cost of shorter transitions.
- Recovery → Auto: rerun the same Load Video graph after interruption. The saved seed overrides randomization for unfinished work. Restart ignores existing parts; switch back to Auto to resume. Off disables both reads and writes.
- Long runs store temporary frames and audio under `ComfyUI/user/__neron_h3_swap` until assembly finishes, before Save Video runs. Allow an extra 5.2 GiB for 38 s at 480×864 with 22 frames of overlap. Unwanted interrupted jobs can be deleted while idle.
- Studio keeps the latest Swap render. Open a frame, compare edits and send to Save Video without rerunning H3. Editing requires Clarity from `neron-h3-full-pipeline`. Normal graph saves remain enabled.
- Quick full clip preview (up to 640 px, no RAFT) defaults on over 15 s. Uncheck for full quality. Review ending processes the final 4 s with neighboring frames. Saving always uses full resolution and the selected settings.
- Main includes a hint, clip ratio, presets and custom dimensions (32 px steps). Changing the aspect ratio crops the center. Custom dimensions can exceed 1344×768; check available RAM and VRAM.
- A couple in frame — two runs: «⬅ leftmost» with photo 1, then the result — «➡ rightmost» with photo 2.
- Fast moves, profile, hands in front of the face — glitches are possible.
- 768p and long clips are heavy for 16 GB.

**Needs:** a recent ComfyUI with MiniMax H3 and SAM3 support.

**Credits.** The workflow idea and the swap LoRA — [Akatz Labs](https://huggingface.co/akatz-ai/MiniMax-H3-Character-Swap-LoRA)
(«H3 Character Swap»). Their code (H3 Relay, GPL-3) was not copied: the mechanism is built on native ComfyUI nodes.

---

## Лицензия и атрибуция / License & Attribution

Код пакета распространяется по лицензии **Neron ComfyUI Nodes — Non-Commercial License** (полный текст — в файле [LICENSE](LICENSE)):

- **Только личное некоммерческое использование.** Коммерческое использование, платные продукты и сборки, платные курсы и подписки, платные облачные GPU-сервисы и боты, монетизированные платформы — только по отдельной коммерческой лицензии автора.
- **Обязательная атрибуция.** В любых копиях, форках и сборках должны сохраняться уведомление об авторских правах, имя автора **neron43** и ссылка на оригинальный репозиторий: https://github.com/neron5480-cell/neron43 (этот пакет: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Swap).
- **Запрет ребрендинга и перелицензирования.** Нельзя убирать или заменять бренд «Neron», переименовывать пакет/ноды под другой бренд, перелицензировать код (в т.ч. под MIT, Apache-2.0, GPL) или выдавать его за свою работу без письменного разрешения автора.

The package code is licensed under the **Neron ComfyUI Nodes — Non-Commercial License** (full text: [LICENSE](LICENSE)):

- **Personal, non-commercial use only.** Commercial use, paid products and bundles, paid courses and subscriptions, paid cloud GPU services and bots, monetized platforms require a separate commercial license from the author.
- **Mandatory attribution.** All copies, forks and bundles must keep the copyright notice, the author name **neron43** and a working link to the original repository: https://github.com/neron5480-cell/neron43 (this package: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Swap).
- **No rebranding, no relicensing.** You may not remove or replace the “Neron” branding, rename the package/nodes to another brand, relicense the code (including under MIT, Apache-2.0 or GPL), or present it as your own work without written permission from the author.

Author: **Roman (neron43)** · GitHub: https://github.com/neron5480-cell · Civitai: https://civitai.com/user/neron43

Model weights, ComfyUI and third-party libraries are **not** part of the package code and remain under their own licenses.
