# Chỉ số nói và mẫu câu

Không chấm điểm bằng LLM. Mọi chỉ số đều lấy khách quan từ mốc thời gian từng từ của Whisper.

## Mã nguồn

| Phần | Vị trí |
|---|---|
| Chỉ số mỗi lượt | `speech_metrics()` trong `backend/app/utils/parsing.py` |
| Mẫu câu đã dùng | `used_phrase_indices()`, `norm()` trong `backend/app/utils/parsing.py` |
| Tổng kết phiên | `summary()` trong `backend/app/interview/session.py`, `SummaryCard` trong `frontend/src/features/practice/Chat.tsx` |
| Hiển thị | `speechLine()` trong `Chat.tsx`, danh sách mẫu câu trong `Sidebar.tsx` (`frontend/src/features/practice/`) |
| Vạch nhịp nói | `word_beats()` trong `parsing.py`, `frontend/src/lib/rhythm.ts` (+ `rhythm.test.ts`), `frontend/src/components/Rhythm.tsx` |
| Test | `backend/tests/test_parsing.py` |

## `speech_metrics(words)`

| Trường | Ý nghĩa |
|---|---|
| `words` | Số từ. |
| `wpm` | Từ/phút **tính cả ngắt** (từ đầu đến cuối câu). |
| `wpm_speaking` | Từ/phút **khi đang nói**, đã trừ các lần ngắt dài. |
| `long_pauses` | Số lần ngắt dài hơn `LONG_PAUSE_S` (0,7 giây). |
| `low_conf` | Tối đa 6 từ máy nghe chưa chắc (xác suất dưới 0,5), đã bỏ từ chức năng. |
| `beats` | `[đầu, cuối]` của từng từ, tính bằng giây từ từ đầu tiên. Dùng để vẽ vạch nhịp nói, không lưu vào DB. |

- Câu dưới `SHORT_ANSWER_WORDS` (10 từ) không tính tốc độ (`None`), vì quá nhiễu.
- `FUNCTION_WORDS` (a, the, with...) bị loại khỏi `low_conf`, vì Whisper luôn chấm chúng thấp dù nghe đúng.
- Câu trả lời gõ chữ không có `words`, nên không có chỉ số.

## Vạch nhịp nói

Dưới câu trả lời có một hàng khối màu cam: mỗi khối là một từ, dài bằng thời gian nói từ đó; chỗ chấm là lần dừng quá 0,7 giây (`LONG_PAUSE_S`, `rhythm.ts` có hằng số cùng tên và phải bằng nhau). Nhìn vào là thấy mình nói đều hay ngắt quãng, trước khi đọc số.

- **Cùng tỉ lệ thì mới so được:** `span` là số giây ứng với cả chiều ngang. Các câu trong một buổi dùng chung một `span` (câu dài nhất, ít nhất 12 giây), lần đầu và lần nói lại cũng vậy.
- **Bài nói dài** (`LongRhythm`, trang Kiểm tra và Luyện nói 2 phút): cắt thành hàng 30 giây, để 250 từ vẫn nhìn được trên điện thoại. Nói dài 4–3–2 gộp các từ nói liền thành một khối (`stretches()`), vì cả lần kể nằm trên một hàng.
- **Lúc đang ghi âm** (`LiveRhythm`): chưa có chữ nên khối là một đoạn có tiếng giữa hai lần im, tính từ âm lượng micro (`pushLevel()`, ngưỡng đi theo tiếng ồn nền). Chỉ để biết máy đang nghe thấy, không lưu, không gửi đi.
- `beats` không lưu trong lịch sử, nên trang Tiến bộ không vẽ lại được vạch của buổi cũ.

## Mẫu câu đã dùng

- So từng `match` của `data/units.json` với câu nhận dạng sau khi `norm()`. Khớp thì đánh dấu ✓ trong danh sách mẫu câu.
- Chỉ so trên chữ máy nghe được. Nếu máy nghe sai ("I've been booking a shop" thay vì "I've been working as"), mẫu câu sẽ không được tính.
- Lượt "nghe chưa rõ" không được tính.

## Số đo từ phiên đầu (chỉ một phiên, chưa phải kết luận)

Câu quen miệng ("I've been working as...") đạt 115 đến 175 từ/phút. Câu tự nghĩ chỉ 35 đến 66 từ/phút, với 3 đến 7 lần ngắt dài.
