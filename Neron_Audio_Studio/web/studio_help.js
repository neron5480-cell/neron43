import { T } from "./nts_core.js";

// Each row pairs the same step in the two interface languages.
const guides = {
    NeronSongGenerator: [
        ["«Быстро» использует Flash. Для XL и продолжения микса выберите «Качество · XL» → «Модели» (ещё 15,21 ГБ).",
         "Fast uses Flash. For XL songs and mixer continuation choose Quality · XL → Models (15.21 GB extra)."],
        ["При первом запуске нажмите «Модели» внизу и подтвердите загрузку. Для генерации музыки нужен ACE, для сочинения текста — Qwen.",
         "On first use, click Models at the bottom and confirm the download. ACE makes the music, Qwen writes lyrics."],
        ["Опишите, что хочется услышать: «Фанк, 104 BPM, упругий бас, тихий куплет и припев с духовыми». Выберите язык вокала или «Без вокала».",
         "Describe the sound, for example: “Funk, 104 BPM, syncopated bass, a quiet verse and a brass chorus.” Choose a vocal language or Instrumental."],
        ["Нажмите «Создать песню» один раз. Готовый FLAC уже лежит в output/audio. Queue для этого не нужен.",
         "Press Create song once. Your FLAC is saved in output/audio. You can leave Queue alone."],
        ["В готовой схеме песня уже подключена к Пульту. Нажмите «Открыть в студии», затем «Играть». «Ещё дубль» создаст другой вариант на том же канале.",
         "The song is already wired to the mixer in the supplied workflow. Click Open in Studio, then Play. Another take updates the same channel."]
    ],
    NeronAudioLoader: [
        ["Выберите файл или загрузите свой. Нажмите ▶ и проверьте начало и конец отрывка.",
         "Select a file or upload one. Press ▶ and check where your excerpt starts and ends."],
        ["В готовой схеме два загрузчика уже подключены к декам DJ. Для отдельной дорожки соедините audio со свободным входом audio_N Пульта.",
         "The two loaders in the supplied workflow feed the DJ decks. For a separate track, connect audio to a free audio_N mixer input."]
    ],
    NeronDrumMachine: [
        ["Выберите набор default. В первой строке KICKS включите шаги 1, 5, 9 и 13. Нажмите ▶.",
         "Choose the default kit. In the KICKS row, turn on steps 1, 5, 9 and 13. Press ▶."],
        ["Добавьте хлопок на шагах 5 и 13. Чем выше BPM, тем быстрее ритм. Подключите audio к Пульту или сохраните WAV в output/Neron_Loops.",
         "Add claps on steps 5 and 13. Higher BPM means a faster beat. Connect audio to the mixer or save a WAV in output/Neron_Loops."],
        ["Свои звуки: папка = инструмент. Положите WAV/FLAC/OGG/MP3 в input/Neron_Drums/<кит>/<папка>/ (кнопка ПАПКА ЗВУКОВ), нажмите ⟳ и добавьте дорожку кнопкой ＋ ДОРОЖКА.",
         "Your own sounds: one folder = one instrument. Put WAV/FLAC/OGG/MP3 files into input/Neron_Drums/<kit>/<folder>/ (SOUND FOLDER button), press ⟳ and add a track with ＋ TRACK."]
    ],
    NeronPianoRoll: [
        ["Сетка, масштаб и проекты доступны через «Эксперт».", "Expert reveals grid, zoom and projects."],
        ["Выберите встроенный инструмент. Нарисуйте три ноты подряд: до, ми, соль. Слева направо идёт время, снизу вверх растёт высота звука.",
         "Choose a built-in instrument. Draw C, E and G one after another. Time runs from left to right; higher notes sit higher on the grid."],
        ["Нажмите ▶. Если мелодия отстаёт от бита, выровняйте BPM. Выход audio подключите к свободному входу audio_N на Пульте.",
         "Press ▶. If the melody drifts away from the beat, match their BPM. Connect audio to a free audio_N input on the mixer."],
        ["Свои сэмплы: папки со звуками из input/Neron_Drums/<кит>/ появляются в списке инструментов («Сэмплы из папок»). Выберите файл, ноту записи (root) и «по длине» при необходимости.",
         "Your own samples: sound folders from input/Neron_Drums/<kit>/ appear in the instrument list (“Samples from folders”). Choose the file, the root note and “by length” if needed."]
    ],
    NeronMusic: [
        ["В готовом примере откройте «Пианино» и выберите BASS (бас), PAD (аккорды) или LEAD (соло).",
         "In the demo, open Piano and select BASS, PAD (chords) or LEAD (melody)."],
        ["«Эксперт» открывает выбор сэмплов у барабанов и сетку у пианино. Чтобы ИИ развил вашу идею, нажмите «Продолжить» на Главном пульте.",
         "Expert reveals drum samples or the piano grid. Press Continue on the main mixer to develop your idea with AI."],
        ["Выход drums даёт только барабаны. В готовой схеме все партии уже идут через Студию на Главный пульт.",
         "The drums output isolates percussion. In the supplied workflow all parts already reach the main mixer through Studio."],
        ["Свои звуки для барабанов и пианино: папки в input/Neron_Drums/<кит>/ (WAV/FLAC/OGG/MP3). В барабанах — ＋ ДОРОЖКА и ПАПКА ЗВУКОВ, в пианино — группа «Сэмплы из папок».",
         "Your own samples for drums and piano: folders in input/Neron_Drums/<kit>/ (WAV/FLAC/OGG/MP3). Drums: ＋ TRACK and SOUND FOLDER; Piano: the “Samples from folders” group."],
        ["На первой вкладке соберите бит, на второй добавьте мелодию. Нажмите «Всё вместе», чтобы услышать обе партии.",
         "Create a beat on the first tab and add a melody on the second. Press All to hear both parts."],
        ["Для обработки по дорожкам ведите sounds в Студию. Для одного готового сигнала используйте audio. Оба выхода на одном Пульте удвоят звучание.",
         "Route sounds to Studio for track controls, or use audio for a single mix. Sending both to the same mixer doubles the sound."]
    ],
    NeronStudio: [
        ["Соедините «Музыка» → sounds → «Студия». Включите ▶ и выровняйте громкость дорожек, затем добавьте немного эха.",
         "Connect Music → sounds → Studio. Press ▶, balance the tracks, then add a little reverb."],
        ["Соедините sounds → audio_N Пульта. Если регулировки не слышны, отключите «Пропустить».",
         "Connect sounds → audio_N on the mixer. If your changes have no effect, turn Bypass off."]
    ],
    NeronSoundCube: [
        ["Добавьте до восьми звуков, например удар, хлопок и голос. Прослушайте каждый отдельно.",
         "Add up to eight sounds, such as a kick, a clap and a voice. Preview each one."],
        ["Подключите sounds к Сэмплеру для ритма, к audio_N Пульта для отдельных каналов или к pad_sounds DJ-пульта для игры вручную.",
         "Connect sounds to Sampler to sequence a beat, to mixer audio_N for separate channels, or to DJ pad_sounds to play live."]
    ],
    NeronSampler: [
        ["Подключите sounds от «Звук ×8». Расставьте блоки на сетке и нажмите ▶. Левый край блока задаёт момент звучания.",
         "Connect sounds from Sound ×8. Place blocks on the grid and press ▶. A block starts playing at its left edge."],
        ["Подключите sounds к audio_N Пульта. Если слышны исходники вместо ритма, отключите «Пропустить».",
         "Connect sounds to audio_N on the mixer. If you hear the originals instead of the sequence, switch Bypass off."]
    ],
    NeronDJPult: [
        ["Подключите два трека к deck_a и deck_b. Запустите A, затем B. Плавно сдвиньте нижний фейдер от A к B.",
         "Connect two tracks to deck_a and deck_b. Start A, then B. Slide the crossfader slowly from A to B."],
        ["Начните запись и остановите её после перехода. Без записи Queue сводит две деки автоматически. Одна дека передаёт звук без копии файла.",
         "Start recording and stop after the transition. With no recording, Queue blends two decks automatically. One deck passes audio through without a file copy."]
    ],
    NeronMixer: [
        ["«Эксперт» → «✂ Монтаж». Щёлкните по волне в месте разреза, нажмите «Разрезать». Тяните середину фрагмента по времени, края — для обрезки. «Копия» добавит фрагмент в конец дорожки.",
         "Expert → ✂ Edit clips. Click a waveform where you want to split, then click Split. Drag the middle to move or the edges to trim. Duplicate appends a copy to the track."],
        ["Для точного монтажа задайте начало, длину, громкость и плавный вход/выход. «Исходник» возвращает выбранную дорожку целиком. «Готово» закрывает инструменты, монтаж остаётся. Запишите микс кнопкой «Сохр. WAV».",
         "Set start time, length, gain and fades for precise edits. Original restores the selected track. Done hides the tools and keeps your edits. Use Save WAV to export."],
        ["После генерации «▶ Переход» включает воспроизведение за два удара до стыка с музыкой ИИ.",
         "After generation, ▶ Transition plays from two beats before the AI extension."],
        ["Нажмите «Играть» и проверьте, какие дорожки слышны. «Продолжить» передаёт последние 24 секунды микса в XL. ИИ допишет 8 тактов в отдельный FLAC вместе с вашим началом. «Ещё» продолжает полученный файл.",
         "Press Play to check audible tracks. Continue feeds the last 24 seconds of the mix to XL. AI adds 8 bars to your intro in a separate FLAC. Add extends that file."],
        ["В «Эксперте» доступны 4, 8 или 16 тактов (4/4), эффекты, повторы и проекты. Видео появляется при подключении ролика.",
         "Expert offers 4, 8 or 16 bars (4/4), effects, repeats and projects. Video controls appear when you connect a clip."],
        ["В готовой схеме до первой песни звучит пример. Готовая песня приходит на audio_4. Выключите S на этом канале, чтобы услышать вместе с ней другие дорожки.",
         "The supplied workflow plays the demo until a song is ready on audio_4. Turn off S on that channel to hear the other tracks with it."],
        ["Начните с одного входа audio_1. Нажмите ▶. M выключает канал, S оставляет только выбранные каналы. Если звук хрипит, снизьте общую громкость.",
         "Start with audio_1 and press ▶. M mutes a channel; S solos selected channels. If you hear distortion, lower the master level."],
        ["Сохраните WAV в output/Neron_Mixes. Для клипа подключите video и сохраните видео в output/Neron_Videos. Повторять Queue после сохранения не требуется.",
         "Save a WAV to output/Neron_Mixes. For a clip, connect video and save to output/Neron_Videos. You can skip Queue after saving."]
    ],
    NeronVideoCube: [
        ["Добавьте один ролик, затем второй. Подключите videos к Видео-сэмплеру или прямо к video Пульта.",
         "Add one clip, then another. Connect videos to Video Sampler or directly to the mixer’s video input."],
        ["Проверьте порядок воспроизведения. Если ролик пропал после переноса проекта, выберите его заново на этом компьютере.",
         "Check the playback order. If a clip goes missing after moving a project, select the file again on this computer."]
    ],
    NeronVideoSampler: [
        ["Подключите «Видео ×24». Выделите фрагмент и добавьте его в монтаж. Проверьте переход к следующему фрагменту.",
         "Connect Video ×24. Select a section and add it to the edit. Check the transition to the next section."],
        ["Отключите «Пропустить» для показа монтажа. Подайте videos на вход video Пульта. Если нужен только музыкальный фон, отключите звук роликов.",
         "Turn Bypass off to play the edit. Route videos to the mixer’s video input. Mute the clips if you only want your music."]
    ],
    NeronAudioVideoCombine: [
        ["Подайте ролик на video или кадры на images. Для кадров укажите fps — число кадров в секунду. Вход audio заменяет исходный звук.",
         "Connect a clip to video or frames to images. For frames, set fps (frames per second). The audio input replaces the original soundtrack."],
        ["Нажмите Queue. В первом режиме MP4 готовый клип Пульта или Поля с тем же звуком открывается по исходному пути. Для отдельной версии выберите другой формат.",
         "Press Queue. The first MP4 mode reuses a finished mixer or Field clip with matching audio. Select another format for a separate export."]
    ],
    NeronArrange: [
        ["Добавьте видео или подключите звук к audio_1 и поставьте его на дорожку. Перемещайте блоки по времени, тяните края для обрезки.",
         "Add video or connect audio_1 and place it on a track. Drag blocks to change timing and drag edges to trim."],
        ["Проверьте начало и конец через ▶. Сохраните проект для дальнейшего монтажа, WAV для прослушивания или видео для показа.",
         "Use ▶ to check the start and end. Save the project for later editing, a WAV for listening, or a video for viewing."]
    ],
    NeronDancerClip: [
        ["Загрузите короткий танец и включите ▶ на музыкальной ноде. Провода не нужны. В тишине движение останавливается.",
         "Load a short dance clip and press ▶ on a music node. No cables are needed. The dancer stops when the music stops."],
        ["Сначала подберите число ударов в круге, затем сдвиг. Анимация остаётся на холсте, в экспорт Пульта она не входит.",
         "Set beats per loop first, then adjust the offset. This canvas animation stays out of the mixer export."]
    ],
    NeronAudioTheme: [
        ["Выберите тему и проверьте читаемость текста на Пульте. Переключатель RU/EN меняет язык студии, язык вокала задаётся отдельно.",
         "Choose a theme and check the mixer text for readability. RU/EN changes the studio interface. Select the vocal language separately."],
        ["Сохраните понравившуюся тему перед экспериментами с цветами. На музыку настройки оформления не влияют.",
         "Save your preferred theme before trying other colours. Appearance settings leave the audio unchanged."]
    ],
    NeronTheme: [
        ["Эта нода управляет цветами студии в старых схемах. Выберите оформление и проверьте контраст кнопок.",
         "This node controls studio colours in older workflows. Choose a theme and check the button contrast."],
        ["Для новой схемы используйте Neron Audio Theme. Подключать звук или запускать Queue для смены цветов не нужно.",
         "Use Neron Audio Theme for new workflows. To change colours, you can leave audio disconnected and skip Queue."]
    ]
};

export function quickStart(type, plain = false) {
    const heading = T("Быстрый старт", "Quick start");
    const steps = guides[type].map(([ru, en], i) => `${i + 1}. ${T(ru, en)}`);
    const reset = T("«Сброс» внизу: нажмите дважды, чтобы вернуть базовые настройки этой ноды. Файлы на диске сохранятся.",
        "Click Reset at the bottom twice to restore this node’s defaults. Files on disk are kept.");
    if (plain) return [heading, ...steps, reset, "", ""].join("\n");
    return `<b>${heading}</b><br>${steps.join("<br>")}<br>${reset}<br><br>`;
}
