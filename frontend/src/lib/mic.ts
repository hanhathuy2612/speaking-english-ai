/** Why the microphone did not open, as something the learner can act on (shown after "Không mở được micro: "). */
export function micProblem(err: unknown, secure = true): string {
  if (!secure) return 'trình duyệt chỉ cho dùng micro khi mở app qua https:// hoặc localhost.';
  const name = err instanceof Error || err instanceof DOMException ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'trình duyệt đang chặn. Bấm biểu tượng cạnh địa chỉ trang, cho phép micro rồi thử lại.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'không tìm thấy micro nào. Cắm micro hoặc tai nghe rồi thử lại.';
    case 'NotReadableError':
    case 'AbortError':
      return 'ứng dụng khác đang dùng micro. Đóng ứng dụng đó rồi thử lại.';
    default:
      return err instanceof Error ? err.message : String(err);
  }
}
