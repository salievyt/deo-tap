import {ApiError} from "../../shared/api";
export async function uploadMenuPhoto(file: File, org: number): Promise<string> {
  if (file.size > 20 * 1024 * 1024) throw new Error("Выберите фото до 20 МБ.");
  if (!file.type.startsWith("image/")) throw new Error("Выберите изображение.");
  const objectUrl = URL.createObjectURL(file);
  let blob: Blob;
  try {
    const image = new Image(); image.src = objectUrl;
    await image.decode().catch(() => {throw new Error("Не удалось открыть фото. Сохраните его в JPG, PNG или WebP.");});
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Не удалось обработать фото.");
    context.fillStyle = "white"; context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image, 0,0,canvas.width,canvas.height);
    blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Не удалось сжать фото.")), "image/jpeg", 0.82));
  } finally { URL.revokeObjectURL(objectUrl); }
  if (blob.size > 2 * 1024 * 1024) throw new Error("Фото слишком большое после сжатия. Выберите другое.");
  const csrf = document.cookie.split("; ").find(c => c.startsWith("csrftoken="))?.split("=")[1] ?? "";
  const response = await fetch(`/api/v1/uploads?organization=${org}`, {method:"POST", credentials:"same-origin", headers:{"Content-Type":"image/jpeg","X-CSRFToken":decodeURIComponent(csrf)}, body:blob});
  // Proxies may answer 413/5xx with plain text; never surface a JSON parse error.
  const data = await response.json().catch(() => null) as {url?: unknown; detail?: unknown} | null;
  if (!response.ok) throw new ApiError(response.status, typeof data?.detail === "string" ? data.detail : response.status === 413 ? "Фото должно быть меньше 2 МБ." : "Не удалось загрузить фото. Повторите попытку.");
  if (typeof data?.url !== "string") throw new Error("Не удалось загрузить фото. Повторите попытку.");
  return data.url;
}
