import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[1]))
from shared.config import get_env


def test_root_env_is_loaded():
    assert get_env("OPENAI_API_KEY")
