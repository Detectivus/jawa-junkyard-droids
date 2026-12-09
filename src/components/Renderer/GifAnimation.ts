import { parseGIF, decompressFrame, type ParsedGif } from "gifuct-js";

/** Минимальные локальные типы WebCodecs: ImageDecoder ещё отсутствует в DOM lib некоторых версий TypeScript. */
export interface GifCrop {
    x: number;
    y: number;
    width: number;
    height: number;
}
interface GifVideoFrame {
    readonly duration: number | null;
    close(): void;
}

interface GifDecodeResult {
    readonly image: GifVideoFrame;
}

interface GifDecoderTrack {
    readonly frameCount: number;
}

interface GifDecoderTracks {
    readonly ready: Promise<void>;
    readonly selectedTrack: GifDecoderTrack | null;
}

interface GifImageDecoder {
    readonly tracks: GifDecoderTracks;
    decode(options: { frameIndex: number; completeFramesOnly?: boolean }): Promise<GifDecodeResult>;
    close(): void;
}

interface GifImageDecoderConstructor {
    new (init: { data: ArrayBuffer; type: string; preferAnimation?: boolean }): GifImageDecoder;
}

interface DecodedFrame {
    bitmap: ImageBitmap;
    durationMs: number;
}

/** Источник кадров GIF: декодирует по одному кадру, чтобы не держать в памяти всю анимацию. */
interface GifFrameSource {
    readonly frameCount: number;
    decode(index: number): Promise<DecodedFrame>;
    close(): void;
}

/** Аппаратное декодирование через WebCodecs. Доступно только в защищённом контексте (HTTPS или localhost). */
class WebCodecsFrameSource implements GifFrameSource {
    private constructor(private decoder: GifImageDecoder | null, readonly frameCount: number) {}

    static async create(data: ArrayBuffer, Decoder: GifImageDecoderConstructor, source: string): Promise<WebCodecsFrameSource> {
        const decoder = new Decoder({ data, type: "image/gif", preferAnimation: true });
        await decoder.tracks.ready;
        const track = decoder.tracks.selectedTrack;
        if (!track || track.frameCount < 1) {
            decoder.close();
            throw new Error(`GIF не содержит кадров: ${source}`);
        }
        return new WebCodecsFrameSource(decoder, track.frameCount);
    }

    async decode(index: number): Promise<DecodedFrame> {
        if (!this.decoder) throw new Error("GIF-декодер уже закрыт.");
        const result = await this.decoder.decode({ frameIndex: index, completeFramesOnly: true });
        try {
            const bitmap = await createImageBitmap(result.image as unknown as ImageBitmapSource);
            const durationMs = result.image.duration && result.image.duration > 0
                ? result.image.duration / 1000
                : 100;
            return { bitmap, durationMs };
        } finally {
            result.image.close();
        }
    }

    close(): void {
        this.decoder?.close();
        this.decoder = null;
    }
}

type GifImageFrame = Parameters<typeof decompressFrame>[0];
type PendingDisposal = { type: number; left: number; top: number; width: number; height: number; saved: ImageData | null };

/**
 * Программное декодирование GIF на JS (gifuct-js) для браузеров и страниц без WebCodecs,
 * например при открытии игры по HTTP с IP-адреса. Кадры собираются последовательно
 * на одном холсте с учётом disposal-режимов GIF; в памяти хранится только текущий кадр.
 */
class JsFrameSource implements GifFrameSource {
    readonly frameCount: number;
    private readonly frames: GifImageFrame[];
    private readonly canvas: HTMLCanvasElement;
    private readonly ctx: CanvasRenderingContext2D;
    private readonly patchCanvas: HTMLCanvasElement;
    private readonly patchCtx: CanvasRenderingContext2D;
    private lastIndex = -1;
    private pending: PendingDisposal | null = null;

    constructor(data: ArrayBuffer, source: string, private readonly gif: ParsedGif = parseGIF(data)) {
        this.frames = gif.frames
            .filter((frame): frame is GifImageFrame => "image" in frame)
            .map((frame) => frame.gce ? frame : { ...frame, gce: JsFrameSource.defaultGce() });
        this.frameCount = this.frames.length;
        if (this.frameCount < 1) throw new Error(`GIF не содержит кадров: ${source}`);

        this.canvas = document.createElement("canvas");
        this.canvas.width = gif.lsd.width;
        this.canvas.height = gif.lsd.height;
        const ctx = this.canvas.getContext("2d", { willReadFrequently: true });
        this.patchCanvas = document.createElement("canvas");
        const patchCtx = this.patchCanvas.getContext("2d");
        if (!ctx || !patchCtx) throw new Error("Canvas 2D недоступен для декодирования GIF.");
        this.ctx = ctx;
        this.patchCtx = patchCtx;
    }

    private static defaultGce(): GifImageFrame["gce"] {
        return {
            byteSize: 4, codes: [], delay: 10, terminator: 0, transparentColorIndex: 0,
            extras: { userInput: false, transparentColorGiven: false, future: 0, disposal: 0 }
        };
    }

    async decode(index: number): Promise<DecodedFrame> {
        // Кадры GIF зависят от предыдущих, поэтому при переходе не на следующий кадр
        // собираем изображение заново с начала анимации.
        if (index !== this.lastIndex + 1) {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
            this.pending = null;
            this.lastIndex = -1;
        }

        let delay = 100;
        while (this.lastIndex < index) delay = this.composite(this.lastIndex + 1);
        const bitmap = await createImageBitmap(this.canvas);
        return { bitmap, durationMs: delay };
    }

    private composite(index: number): number {
        const previous = this.pending;
        if (previous?.type === 2) {
            this.ctx.clearRect(previous.left, previous.top, previous.width, previous.height);
        } else if (previous?.type === 3 && previous.saved) {
            this.ctx.putImageData(previous.saved, previous.left, previous.top);
        }

        const frame = decompressFrame(this.frames[index], this.gif.gct, true);
        const { left, top, width, height } = frame.dims;
        const saved = frame.disposalType === 3 && width > 0 && height > 0
            ? this.ctx.getImageData(left, top, width, height)
            : null;

        if (width > 0 && height > 0) {
            // putImageData затирает альфу, поэтому кладём патч на отдельный холст
            // и накладываем его через drawImage — прозрачные пиксели не стирают предыдущий кадр.
            this.patchCanvas.width = width;
            this.patchCanvas.height = height;
            this.patchCtx.putImageData(new ImageData(new Uint8ClampedArray(frame.patch), width, height), 0, 0);
            this.ctx.drawImage(this.patchCanvas, left, top);
        }

        this.pending = { type: frame.disposalType, left, top, width, height, saved };
        this.lastIndex = index;
        return frame.delay > 0 ? frame.delay : 100;
    }

    close(): void {
        this.canvas.width = 0;
        this.patchCanvas.width = 0;
        this.pending = null;
    }
}

/**
 * Потоковое воспроизведение GIF в Canvas 2D.
 * Использует WebCodecs ImageDecoder, если он доступен, иначе — программный декодер на JS.
 * В памяти удерживается только текущий кадр, а не весь набор кадров GIF.
 */
export class GifAnimation {
    private decoder: GifFrameSource | null = null;
    private frameCount = 0;
    private frameIndex = 0;
    private currentFrame: ImageBitmap | null = null;
    private currentDurationMs = 100;
    private nextFrameAt = 0;
    private decoding = false;
    private generation = 0;
    private activeStartedAt = Number.NaN;
    private readonly loadedAt = performance.now();
    private loaded = false;

    private constructor(private readonly source: string) {}

    static async load(source: string): Promise<GifAnimation> {
        const animation = new GifAnimation(source);
        await animation.initialize();
        return animation;
    }

    private async initialize(): Promise<void> {
        const response = await fetch(this.source);
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${this.source}`);
        const data = await response.arrayBuffer();

        // Обращаемся через globalThis и собственный тип, поскольку не все версии
        // TypeScript включают ImageDecoder в стандартную библиотеку DOM.
        // ImageDecoder есть только в защищённом контексте (HTTPS/localhost), поэтому
        // при открытии по HTTP с IP-адреса используем программный декодер.
        const Decoder = (globalThis as typeof globalThis & {
            ImageDecoder?: GifImageDecoderConstructor;
        }).ImageDecoder;
        if (Decoder) {
            try {
                // ImageDecoder может «отсоединить» буфер, поэтому отдаём ему копию.
                this.decoder = await WebCodecsFrameSource.create(data.slice(0), Decoder, this.source);
            } catch (error) {
                console.warn(`WebCodecs не смог декодировать GIF, используется JS-декодер: ${this.source}`, error);
            }
        }
        this.decoder ??= new JsFrameSource(data, this.source);

        this.frameCount = this.decoder.frameCount;
        await this.loadFrame(0);
        this.activeStartedAt = this.loadedAt;
        this.nextFrameAt = performance.now() + this.currentDurationMs;
        this.loaded = true;
    }

    private async loadFrame(index: number): Promise<void> {
        if (!this.decoder) return;
        const requestGeneration = ++this.generation;
        this.decoding = true;

        try {
            const { bitmap, durationMs } = await this.decoder.decode(index);

            // Если за время декодирования запросили другой кадр, не подменяем им текущий.
            if (requestGeneration !== this.generation) {
                bitmap.close();
                return;
            }

            this.currentFrame?.close();
            this.currentFrame = bitmap;
            this.frameIndex = index;
            this.currentDurationMs = Math.max(20, durationMs);
            this.nextFrameAt = performance.now() + this.currentDurationMs;
        } finally {
            if (requestGeneration === this.generation) this.decoding = false;
        }
    }

    draw(
        context: CanvasRenderingContext2D,
        x: number,
        y: number,
        width: number,
        height: number,
        startedAt: number,
        mode: "loop" | "once" | "hold",
        crop?: GifCrop
    ): void {
        if (!this.loaded || !this.currentFrame) return;

        const effectiveStart = startedAt || this.loadedAt;
        if (effectiveStart !== this.activeStartedAt) {
            this.activeStartedAt = effectiveStart;
            if (this.frameIndex !== 0 || this.decoding) void this.loadFrame(0);
            else this.nextFrameAt = performance.now() + this.currentDurationMs;
        }

        const now = performance.now();
        if (!this.decoding && now >= this.nextFrameAt) {
            const isLastFrame = this.frameIndex >= this.frameCount - 1;
            if (!(mode !== "loop" && isLastFrame)) {
                const nextIndex = isLastFrame ? 0 : this.frameIndex + 1;
                void this.loadFrame(nextIndex);
            }
        }

        const frame = this.currentFrame;
        if (!frame) return;

        if (crop) {
            // Для NPC координаты и размеры назначения уже рассчитаны относительно
            // исходного холста GIF. Не применяем второй contain-масштаб:
            // он повторно менял бы масштаб и центрировал каждый силуэт отдельно.
            context.drawImage(
                frame,
                crop.x,
                crop.y,
                crop.width,
                crop.height,
                x,
                y,
                width,
                height
            );
            return;
        }

        // Для остальных GIF (стрелки, таймер, доска) сохраняем contain-поведение.
        const imageRatio = frame.width / frame.height;
        const boxRatio = width / height;
        let drawWidth = width;
        let drawHeight = height;

        if (imageRatio > boxRatio) drawHeight = width / imageRatio;
        else drawWidth = height * imageRatio;

        context.drawImage(
            frame,
            0,
            0,
            frame.width,
            frame.height,
            x + (width - drawWidth) / 2,
            y + (height - drawHeight) / 2,
            drawWidth,
            drawHeight
        );
    }

    close(): void {
        this.generation++;
        this.decoder?.close();
        this.decoder = null;
        this.currentFrame?.close();
        this.currentFrame = null;
        this.loaded = false;
        this.decoding = false;
    }
}
