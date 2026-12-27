const COMMANDS: &[&str] = &[
    "read_markdown",
    "save_markdown",
    "read_canvas",
    "save_canvas",
    "list_almacen",
    "create_folder",
    "rename_entry",
    "delete_entry",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
