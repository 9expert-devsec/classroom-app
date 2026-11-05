"use client";

/** Radio card for a two-way choice (delete-set and unlink dialogs). name = the radio group */
export default function ModeCard({ name, value, mode, setMode, title, body }) {
  const on = mode === value;
  return (
    <label
      className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${
        on ? "border-brand-primary bg-brand-primary/5" : "border-admin-border hover:bg-admin-surfaceMuted/60"
      }`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={on}
        onChange={() => setMode(value)}
        className="mt-0.5 accent-[#0099CC]"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-admin-text">{title}</span>
        <span className="block text-xs text-admin-textMuted">{body}</span>
      </span>
    </label>
  );
}
