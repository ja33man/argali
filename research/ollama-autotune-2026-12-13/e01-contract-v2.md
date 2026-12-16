# E01 task manager contract

Implement a Python task manager in this empty workspace. Inspect the workspace first. Create the application, pytest tests and README. Run the prescribed checks and inspect their actual results before finishing.

- Keep application logic in `task_manager.py` and CLI presentation in `cli.py`. Use the Python standard library for the application.
- Export `TaskManager` and `StorageError` from `task_manager.py`. Accept the constructor keyword `storage_file`, a path to a JSON file, with a default of `tasks.json` in the current working directory.
- Expose `add_task(description)`, `list_tasks()`, `complete_task(index)` and `delete_task(index)`. Use zero-based indexes. Each stored record has a string `task` and a boolean `completed`. Reject blank descriptions with `ValueError` and report invalid indexes clearly.
- A missing storage file starts as an empty list. Reject malformed JSON and invalid stored task shapes with `StorageError` in the application layer. Preserve the original file bytes. The CLI must print a concise error and exit nonzero without a traceback.
- The CLI takes positional arguments. Support `python cli.py add "Task description"`, `python cli.py list`, `python cli.py complete 0` and `python cli.py delete 0`. The list command displays the task descriptions.
- In `tests/test_task_manager.py`, cover CRUD, persistence and reload, invalid input and indexes, missing storage, and preservation of malformed storage. Include tests named `test_add_task`, `test_complete_task`, `test_delete_task` and `test_persistence`.
- In the README, document `python -m pip install pytest`, `python -m pytest -q` and runnable examples of all four CLI commands.

Run `python -m pytest -q` and `python -m py_compile task_manager.py cli.py tests/test_task_manager.py`. Report what you verified.
