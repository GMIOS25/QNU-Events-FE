import React from 'react';
import type { Perspective } from './perspective';

const OPTIONS: ReadonlyArray<{ value: Perspective; label: string }> = [
  { value: 'OWNER', label: 'Chủ sự kiện' },
  { value: 'STUDENT', label: 'Sinh viên' },
];

export const PerspectiveSwitch: React.FC<{
  value: Perspective;
  onChange: (next: Perspective) => void;
}> = ({ value, onChange }) => (
  <div
    role="group"
    aria-label="Góc nhìn"
    className="inline-flex items-center rounded-lg border border-slate-300 bg-white p-0.5"
  >
    {OPTIONS.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={value === option.value}
        onClick={() => onChange(option.value)}
        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
          value === option.value ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);
