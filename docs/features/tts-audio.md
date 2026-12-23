# Giọng đọc (TTS) và phát âm thanh

edge-tts, giọng `en-US-JennyNeural`, tốc độ `-10%`, trả về MP3.

## Mã nguồn

| Phần | Vị trí |
|---|---|
| Tạo âm thanh | `tts_bytes()` trong `services/tts.py` (điểm thay thế nếu đổi sang TTS khác) |
| Cache câu cố định | `cached_tts()` trong `services/tts.py` (khóa cache là câu + tốc độ đọc + giọng; giọng giáo viên của bài giảng là `TTS_TEACHER_VOICE`, tốc độ `TTS_TEACHER_RATE`) |
| TTS trước khi cần | `prewarm()` trong `services/tts.py`, chạy nền từ `start_session()` |
| Câu trong phòng tập, lỗi thì trả `None` | `try_tts()` trong `services/tts.py` (tối đa `TIMEOUT_S` = 10 giây) |
| Hàng đợi trong một lượt | `tts_worker()` trong `run_turn()` (`interview/turn.py`) |
| Gửi kèm chữ | `Conn.audio()` trong `utils/ws.py` |
| Phát ở trình duyệt | `useAudioQueue` (`frontend/src/hooks/useAudioQueue.ts`), ghép chữ với âm thanh trong `useInterview.ts` |

## Chi tiết

- Câu cố định (lời chào, câu hỏi chính, câu `simple`, lời kết) đi qua `cached_tts`. Câu do LLM viết (SAY, câu hỏi phụ) đi qua `tts_bytes`.
- `tts_bytes()` và `cached_tts()` nhận `rate` tùy chọn (mặc định `TTS_RATE`). Giáo viên (bài giảng, bài nói 2 phút) truyền `TTS_TEACHER_RATE`. Trang luyện phát âm dùng `SLOW_RATE` (-30%) cho nút "Nghe chậm" (xem [pronunciation-drills.md](pronunciation-drills.md)).
- Hàng đợi trong `run_turn` chứa `(câu, task TTS)`. Task bắt đầu ngay khi có câu, nên các câu được tổng hợp song song; `tts_worker` chờ từng task theo thứ tự rồi gửi. Đo bằng dịch vụ giả (TTS 0,8 giây/câu, 3 câu SAY rồi câu hỏi): câu hỏi tới sau 1,64 giây thay vì 2,98 giây, tiếng đầu tiên không đổi (1,38 giây).
- **Lỗi TTS không làm mất chữ:** edge-tts cần mạng. Khi lỗi, câu vẫn được gửi với `audio: false` và người học đọc trên màn hình. Trước đây câu đó bị bỏ, và lỗi ở lời mở đầu làm đứt kết nối.
- **"Nghe câu này" phát ngay:** NOTE được tổng hợp nền lúc gửi (`Session.note_audio`), và trình duyệt giữ lại để nghe lần sau. Mỗi lượt tốn thêm một yêu cầu edge-tts.
- Trình duyệt chỉ thêm chữ của AI vào mảng màu của người đối thoại **khi câu đó bắt đầu phát**. Nếu người học bấm nói (hoặc gửi chữ) khi audio chưa phát hết, `stop(true)` ngừng tiếng nhưng hiện luôn chữ các câu còn lại, để câu hỏi không bị mất. Đổi bài và hoàn tác thì bỏ hẳn.
- Trong lúc micro mở, câu tới muộn chỉ hiện chữ, không phát (`setQuiet`), để không lọt vào bản ghi.
- Âm thanh của AI được giữ dạng object URL để nút "Nghe lại" dưới tin của AI phát lại. Trình duyệt chặn tự phát tiếng (mở trang mà chưa bấm gì) thì dòng trạng thái chỉ tới nút này.
- Nếu đổi sang TTS trả về WAV/PCM, sửa `type` của Blob trong `speak` (`frontend/src/features/practice/useInterview.ts`, đang là `audio/mpeg`).
