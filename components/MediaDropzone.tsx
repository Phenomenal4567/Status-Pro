'use client';

import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';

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
      className={`rounded-2xl border p-6 text-center transition-colors ${
        dragging
          ? 'border-[#2cc289] bg-[#159969]/10'
          : 'border-white/[0.1] bg-[#141619]'
      } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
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

      <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl bg-[#1b1e22] text-[#2cc289] border border-white/[0.08]">
        <Upload className="h-5 w-5 stroke-[1.75]" />
      </div>

      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#f3f4f6]">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-xs text-[13px] leading-[1.45] text-[#9ca3af]">
        {subtitle}
      </p>

      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#159969] px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#18ad77] active:bg-[#12855b]"
      >
        {buttonLabel}
      </button>

      <p className="mt-3 text-[12px] text-[#737b86]">
        Processed privately on this device
      </p>
    </div>
  );
}
