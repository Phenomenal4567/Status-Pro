'use client';

import React, { useRef, useState } from 'react';
import { Upload, ShieldCheck } from 'lucide-react';

interface MediaDropzoneProps {
  accept: string;
  multiple?: boolean;
  title: string;
  subtitle: string;
  buttonLabel?: string;
  onFilesSelected: (files: File[]) => void;
  disabled?: boolean;
}

export function MediaDropzone({
  accept,
  multiple = false,
  title,
  subtitle,
  buttonLabel = 'Choose from Photos or Files',
  onFilesSelected,
  disabled = false,
}: MediaDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    onFilesSelected(files);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!disabled) handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-3xl border border-dashed p-6 text-center transition-colors ${
        dragging
          ? 'border-emerald-400 bg-emerald-500/10'
          : 'border-white/[0.14] bg-[#131817]'
      } ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />

      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-400 ring-1 ring-emerald-400/20">
        <Upload className="h-5 w-5" />
      </div>

      <h2 className="text-base font-semibold text-white">{title}</h2>
      <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{subtitle}</p>

      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 transition-transform active:scale-[0.98] hover:bg-emerald-400"
      >
        {buttonLabel}
      </button>

      <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
        Processed locally on your device — never uploaded
      </p>
    </div>
  );
}
