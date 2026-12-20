// Process and transaction on every line let a lock wait's holder be matched with its own statements.
export function journeyDatabaseCommand(): string[] {
  return ["postgres",
    "-c", "log_min_duration_statement=250",
    "-c", "log_parameter_max_length=0",
    "-c", "log_line_prefix=%m [%p] %x %a ",
    "-c", "log_lock_waits=on",
    "-c", "log_checkpoints=on"];
}
