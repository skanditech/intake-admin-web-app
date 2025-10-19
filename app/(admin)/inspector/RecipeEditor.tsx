"use client";
import { useEffect, useState } from "react";
import { RecipeOverviewSchema, type RecipeOverview } from "@/lib/recipe-schema";

export default function RecipeEditor({
  initial,
  onGenerate,
}: {
  initial: RecipeOverview;
  onGenerate: (r: RecipeOverview) => void;
}) {
  const [text, setText] = useState<string>(JSON.stringify(initial, null, 2));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText(JSON.stringify(initial, null, 2));
  }, [initial]);

  function validateAndSave() {
    try {
      const parsed = JSON.parse(text);
      const recipe = RecipeOverviewSchema.parse(parsed);
      setError(null);
      onGenerate(recipe);
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="border rounded p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="font-medium">Recipe JSON (overview)</div>
        <div className="flex gap-2">
          <button
            className="px-3 py-1.5 rounded bg-slate-700 text-white"
            onClick={validateAndSave}
          >
            Save
          </button>
          {/* Future: LLM button here */}
          <button
            className="px-3 py-1.5 rounded bg-emerald-600 text-white"
            onClick={() => alert("LLM draft coming soon")}
          >
            Draft with LLM
          </button>
        </div>
      </div>
      <textarea
        className="w-full h-[420px] font-mono text-sm border rounded p-2"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {error && (
        <div className="text-sm text-red-600 whitespace-pre-wrap">{error}</div>
      )}
    </div>
  );
}
