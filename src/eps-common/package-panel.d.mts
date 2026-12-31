export function mountMeetings(host: HTMLElement, options: {
  app: string; local?:()=>unknown[]|undefined; format?: string; open?: (file: File) => Promise<void>;
  save: (value: unknown, name:string) => void;
}): () => void
