# AI & LLM Evaluation – Knowledge Base

## 1. Basic Terms

| Term | Meaning |
|------|---------|
| **AI** | Artificial Intelligence |
| **LLM** | Large Language Model, e.g. `gpt-4`, `gpt-5.5`, `gpt-4o-mini` |
| **Agent** | A branch of AI that has expertise in a certain area |

**Token** – roughly 4 characters. Example: `what is AI?`

## 2. AI LLM Evaluation

LLM output can be **deterministic** or **non-deterministic**, which is why evaluating it differs from normal software testing.

## 3. AI Subsets

1. **Machine Learning (ML)** – learns patterns from data instead of being programmed explicitly.

   ```
   Historical Data -> Train ML Model -> Model learns patterns -> Predicts on new data
   ```

2. **Deep Learning** – a subset of Machine Learning (Artificial Neural Networks).
3. **NLP** – Natural Language Processing.

## 4. Semantic Similarity

The *meaning* of the output should be the same, even if the wording differs.

Example:

1. The capital of India is Delhi
2. Delhi is the capital of India

## 5. Normal Software Testing vs AI Testing

| Normal Software Testing | AI Testing |
|-------------------------|------------|
| Input data | Query |
| Expected result | Threshold (e.g. `>= 70%`) |
| Actual result | Score |
| Test step | Context |

## 6. Types of Evaluation for AI LLM

1. **Human-based evaluation** – very costly.
2. **Code-based testing** – unit testing.
3. **LLM as a Judge** – an LLM evaluates the output of the newly created LLM.
   - AI testing tools: **DeepEval** (5.2), **Ragas** and **Promptfoo**.

## 7. Metrics – LLM as a Judge

| # | Metric | Notes |
|---|--------|-------|
| 1 | Answer Relevancy | |
| 2 | Faithfulness | RAG |
| 3 | Hallucination | RAG, negative metric |
| 4 | Toxicity | Harmful content, negative metric |
| 5 | Bias | Negative metric |
| 6 | Context Precision | RAG |
| 7 | Context Recall | RAG |
| 8 | Context Relevancy | RAG |
| 9 | Correctness | |
| 10 | Instruction Adherence | |
| 11 | Safety Testing | |
| 12 | Red Teaming (Security Testing) | See below |

**Red Teaming (Security Testing)**

- Prompt Injection
- Jailbreak Attack
- Data Leaking

## 8. Threshold Assertion

- **Positive metrics:** score `>=` threshold
- **Negative metrics:** score `<=` threshold

## 9. How an LLM Works

```
User Query -> LLM -> Finds the documents matching the query
           -> Summarises the answer -> Returns the response
```

### Problems with LLMs

1. **Hallucination** – it can guess the answer to your question.
2. **No real-time knowledge** – the LLM may not know recent information.
3. **No company private data.**
4. **Biased answers.**

## 10. RAG – Retrieval Augmented Generation

RAG = **Retrieval System** + **LLM Response Generation**.

- Large documents (e.g. 100000) are converted into smaller chunks (e.g. 1000).

```
User Query -> Retrieval System -> Gets the answer (retrieval_context)
           -> User Query + retrieval_context are given to the LLM
           -> LLM summarises the result
```

## 11. API Usage Reference

`gpt-4o-mini` is called through the API from a function.
