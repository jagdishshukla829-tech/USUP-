import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  ImagePlus,
  Loader2,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  deleteStudioImage,
  editStudioImage,
  fetchStudioGallery,
  generateStudioImage,
} from '../lib/api';
import type { StudioImage } from '../types';
import { CameraModal } from './CameraModal';

const GENERATION_STYLES = [
  { id: 'realistic', label: 'Realistic Photography' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'anime', label: 'Anime' },
  { id: 'cartoon', label: 'Cartoon' },
  { id: '3d', label: '3D Artwork' },
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'portrait', label: 'Portraits' },
  { id: 'landscape', label: 'Landscapes' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'poster', label: 'Posters' },
  { id: 'illustration', label: 'Illustrations' },
  { id: 'product', label: 'Product Photography' },
  { id: 'creative', label: 'Creative Artwork' },
];

const EDIT_STYLES = [
  { id: 'preserve', label: 'Preserve Original Style' },
  { id: 'cinematic', label: 'Cinematic Lighting' },
  { id: 'anime', label: 'Convert to Anime' },
  { id: '3d', label: 'Convert to 3D Artwork' },
  { id: 'illustration', label: 'Editorial Illustration' },
];

const QUICK_EDIT_INSTRUCTIONS = [
  'Replace the background with snow-capped mountains at golden hour',
  'Apply cinematic film lighting and enhance sharpness',
  'Convert this photograph into refined Japanese anime artwork',
  'Transform this image into a clean 3D studio render',
  'Remove unwanted background clutter and replace with a clean studio backdrop',
  'Adjust brightness, contrast, and color balance for magazine-grade clarity',
];

const STYLE_INSPIRATION_CARDS = [
  {
    style: 'architecture',
    title: 'Architectural Daylight',
    image: '/src/assets/images/studio_style_cinematic_1796447498223.jpg',
    prompt:
      'Minimalist concrete courtyard gallery bathed in warm late-afternoon sunlight with geometric shadows',
  },
  {
    style: 'anime',
    title: 'Editorial Anime',
    image: '/src/assets/images/studio_style_illustration_1796447499441.jpg',
    prompt:
      'Quiet coastal train station overlooking calm ocean water at twilight with atmospheric clouds',
  },
  {
    style: 'product',
    title: 'Product Studio',
    image: '/src/assets/images/studio_style_product_1796447499385.jpg',
    prompt:
      'Matte ceramic cup and brushed steel carafe on a pale travertine plinth under diffused studio light',
  },
];

export function ImageStudio() {
  const [mode, setMode] = useState<'generate' | 'edit'>('generate');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('realistic');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:4'>('1:1');
  const [quality, setQuality] = useState<'standard' | 'hd'>('standard');

  // Edit mode state
  const [editInstruction, setEditInstruction] = useState('');
  const [editStyle, setEditStyle] = useState('preserve');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState<StudioImage | null>(null);
  const [gallery, setGallery] = useState<StudioImage[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchStudioGallery()
      .then((imgs) => {
        if (!active) return;
        setGallery(imgs);
        if (imgs.length > 0) setActiveImage(imgs[0]);
      })
      .catch(() => {
        // Gallery unavailable initially
      })
      .finally(() => {
        if (active) setLoadingGallery(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSelectEditFile = (file: File) => {
    setSourceFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourcePreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);

    try {
      const res = await generateStudioImage({
        prompt: prompt.trim(),
        style,
        aspectRatio,
        quality,
      });
      setActiveImage(res.image);
      setGallery((prev) => [res.image, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!sourceFile && !sourcePreviewUrl) || !editInstruction.trim() || loading) return;
    setLoading(true);
    setError(null);

    try {
      const res = await editStudioImage({
        file: sourceFile || undefined,
        sourceDataUrl: !sourceFile ? sourcePreviewUrl || undefined : undefined,
        instruction: editInstruction.trim(),
        style: editStyle,
        aspectRatio,
      });
      setActiveImage(res.image);
      setGallery((prev) => [res.image, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image editing failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteStudioImage(id);
      setGallery((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeImage?.id === id) {
          setActiveImage(next[0] || null);
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete image.');
    }
  };

  const handleDownload = (img: StudioImage) => {
    const a = document.createElement('a');
    a.href = img.imageDataUrl;
    a.download = `usup-studio-${img.id}.png`;
    a.click();
  };

  return (
    <div className="h-full overflow-y-auto bg-white px-4 py-6 dark:bg-slate-950 sm:px-8">
      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleSelectEditFile}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleSelectEditFile(f);
          e.target.value = '';
        }}
      />

      <div className="mx-auto max-w-6xl space-y-8">
        {/* Studio Header & Mode Switch */}
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              USUP AI Image Studio · Text-to-Image &amp; Image-to-Image
            </div>
            <h1 className="font-display mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Visual Creation &amp; Editing Studio
            </h1>
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900 self-start">
            <button
              type="button"
              onClick={() => {
                setMode('generate');
                setError(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'generate'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Wand2 className="h-4 w-4" />
              <span>Text to Image</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                setError(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'edit'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Edit Image</span>
            </button>
          </div>
        </div>

        {/* Main Studio Workspace Split */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Controls Column */}
          <div className="lg:col-span-5">
            {mode === 'generate' ? (
              <form
                onSubmit={(e) => void handleGenerate(e)}
                className="space-y-5 rounded-2xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div>
                  <label
                    htmlFor="studio-prompt"
                    className="block text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    Prompt
                  </label>
                  <textarea
                    id="studio-prompt"
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe the image you want to create — subject, lighting, mood, camera angle, materials…"
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-style"
                    className="block text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    Visual Style
                  </label>
                  <select
                    id="studio-style"
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {GENERATION_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="studio-ratio"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Aspect Ratio
                    </label>
                    <select
                      id="studio-ratio"
                      value={aspectRatio}
                      onChange={(e) =>
                        setAspectRatio(
                          e.target.value as '1:1' | '16:9' | '9:16' | '4:3' | '3:4'
                        )
                      }
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="1:1">1:1 Square</option>
                      <option value="16:9">16:9 Landscape</option>
                      <option value="9:16">9:16 Vertical</option>
                      <option value="4:3">4:3 Classic</option>
                      <option value="3:4">3:4 Portrait</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="studio-quality"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Resolution Tier
                    </label>
                    <select
                      id="studio-quality"
                      value={quality}
                      onChange={(e) => setQuality(e.target.value as 'standard' | 'hd')}
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="standard">Standard Fast</option>
                      <option value="hd">HD 2K Detail</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!prompt.trim() || loading}
                  style={{ backgroundColor: 'var(--usup-accent)' }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Generating Image…</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-4 w-4" />
                      <span>Generate Image</span>
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => void handleEdit(e)}
                className="space-y-5 rounded-2xl border border-slate-200 bg-slate-50/60 p-5 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                    Source Photograph
                  </span>

                  {sourcePreviewUrl ? (
                    <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
                      <img
                        src={sourcePreviewUrl}
                        alt="Source to edit"
                        referrerPolicy="no-referrer"
                        className="max-h-52 w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="mt-2 flex h-36 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 text-center dark:border-slate-700 dark:bg-slate-950">
                      <ImagePlus className="h-7 w-7 text-slate-400" />
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Upload a photo or capture from camera to edit
                      </p>
                    </div>
                  )}

                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>Use Camera</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-instruction"
                    className="block text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    Editing Instruction
                  </label>
                  <textarea
                    id="edit-instruction"
                    rows={3}
                    value={editInstruction}
                    onChange={(e) => setEditInstruction(e.target.value)}
                    placeholder="e.g., Replace background with misty mountains, improve sharpness, convert to anime…"
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {QUICK_EDIT_INSTRUCTIONS.slice(0, 4).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditInstruction(preset)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-left text-xs text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        {preset.length > 42 ? `${preset.slice(0, 42)}…` : preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-style"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Style Transformation
                  </label>
                  <select
                    id="edit-style"
                    value={editStyle}
                    onChange={(e) => setEditStyle(e.target.value)}
                    className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {EDIT_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={(!sourceFile && !sourcePreviewUrl) || !editInstruction.trim() || loading}
                  style={{ backgroundColor: 'var(--usup-accent)' }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Applying Edits…</span>
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal className="h-4 w-4" />
                      <span>Apply Image Edit</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Error Alert */}
            {error && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-xs leading-relaxed text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                <div className="font-semibold">Image Studio Notice</div>
                <p className="mt-1">{error}</p>
              </div>
            )}
          </div>

          {/* Preview & Output Canvas */}
          <div className="lg:col-span-7">
            <div className="flex min-h-[420px] flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/40 p-5 dark:border-slate-800 dark:bg-slate-900/30">
              {loading ? (
                <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-slate-500" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                    {mode === 'generate'
                      ? 'Rendering artwork in USUP AI Image Studio…'
                      : 'Editing photograph while preserving your subject…'}
                  </p>
                </div>
              ) : activeImage ? (
                <div className="space-y-4">
                  <div
                    className={`grid gap-4 ${
                      activeImage.sourceImageDataUrl ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {activeImage.sourceImageDataUrl && (
                      <div>
                        <div className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                          Original Photo
                        </div>
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
                          <img
                            src={activeImage.sourceImageDataUrl}
                            alt="Original source"
                            referrerPolicy="no-referrer"
                            className="max-h-96 w-full object-contain"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      {activeImage.sourceImageDataUrl && (
                        <div className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                          Edited Result
                        </div>
                      )}
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
                        <img
                          src={activeImage.imageDataUrl}
                          alt={activeImage.prompt}
                          referrerPolicy="no-referrer"
                          className="max-h-[440px] w-full object-contain"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {activeImage.prompt}
                      </p>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {activeImage.mode === 'edit' ? 'Edited' : 'Generated'} · {activeImage.style} ·{' '}
                        {activeImage.aspectRatio}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('edit');
                          setSourceFile(null);
                          setSourcePreviewUrl(activeImage.imageDataUrl);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Edit Further</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(activeImage)}
                        style={{ backgroundColor: 'var(--usup-accent)' }}
                        className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                  <Wand2 className="h-8 w-8 text-slate-400" />
                  <h2 className="font-display mt-3 text-lg font-semibold text-slate-900 dark:text-white">
                    Ready to create
                  </h2>
                  <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                    Enter a natural-language prompt or choose one of the style presets below to generate or edit high-craft visuals.
                  </p>
                </div>
              )}
            </div>

            {/* Curated Style Starters */}
            <div className="mt-6">
              <div className="mb-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Style Inspiration Presets
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {STYLE_INSPIRATION_CARDS.map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    onClick={() => {
                      setMode('generate');
                      setStyle(card.style);
                      setPrompt(card.prompt);
                    }}
                    className="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                  >
                    <div className="aspect-4/3 w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                      <img
                        src={card.image}
                        alt={card.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <div className="p-2.5">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {card.title}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Saved Creations Gallery */}
        <div className="border-t border-slate-200 pt-6 dark:border-slate-800">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Your Studio Gallery ({gallery.length})
          </h2>

          {loadingGallery ? (
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="aspect-square animate-pulse rounded-xl bg-slate-100 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : gallery.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Generated and edited images will appear here for download or further editing.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {gallery.map((img) => (
                <div
                  key={img.id}
                  className="group overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                >
                  <button
                    type="button"
                    onClick={() => setActiveImage(img)}
                    className="block aspect-square w-full overflow-hidden bg-slate-100 dark:bg-slate-800"
                  >
                    <img
                      src={img.imageDataUrl}
                      alt={img.prompt}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  </button>
                  <div className="flex items-center justify-between gap-2 p-2.5">
                    <span className="truncate text-xs text-slate-600 dark:text-slate-300">
                      {img.prompt}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDelete(img.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      aria-label="Delete generated image"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
