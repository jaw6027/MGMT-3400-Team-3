import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
export async function downloadFile(
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
  UTI: string,
  dialogTitle: string,
) {
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(
      new Blob([Uint8Array.from(bytes).buffer], { type: mimeType }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } else {
    if (!(await Sharing.isAvailableAsync()))
      throw new Error(
        "Saving and sharing files are unavailable on this device.",
      );
    const file = new File(Paths.cache, filename);
    if (file.exists) file.delete();
    file.write(bytes);
    await Sharing.shareAsync(file.uri, {
      mimeType,
      UTI,
      dialogTitle,
    });
  }
}
