//! Agents asked to answer with one JSON object sometimes wrap it in a ```json
//! fence or put a line of progress before it. The object they meant is the
//! last one in the text; without this, the raw JSON leaked into the chat.

/// The last top-level JSON object in `text`, or `text` itself when there is
/// none.
pub(super) fn json_object(text: &str) -> &str {
    let mut found = None;
    let mut from = 0;
    while let Some(offset) = text[from..].find('{') {
        let start = from + offset;
        let mut stream =
            serde_json::Deserializer::from_str(&text[start..]).into_iter::<serde_json::Value>();
        match stream.next() {
            Some(Ok(value)) if value.is_object() => {
                let end = start + stream.byte_offset();
                found = Some(&text[start..end]);
                from = end;
            }
            _ => from = start + 1,
        }
    }
    found.unwrap_or(text)
}

#[cfg(test)]
mod tests {
    use super::json_object;

    #[test]
    fn finds_the_object_inside_a_fence_or_after_progress_text() {
        assert_eq!(
            json_object("```json\n{\"reply\":\"好\"}\n```"),
            "{\"reply\":\"好\"}"
        );
        assert_eq!(
            json_object("正在整理 {x}。{\"reply\":\"做完了\",\"done\":[1]}"),
            "{\"reply\":\"做完了\",\"done\":[1]}"
        );
        assert_eq!(json_object("只是聊天"), "只是聊天");
    }
}
