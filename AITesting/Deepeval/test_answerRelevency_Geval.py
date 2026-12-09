from deepeval.test_case import LLMTestCase
# from deepeval.test_case import LLMTestParams
from deepeval.test_case import SingleTurnParams
# from deepeval.evaluate import evaluate
from deepeval import assert_test
from deepeval.metrics import GEval
from Chatbot.banking_chatbot import chatbot

def test_answerRelevency():
    query ="How to reset ATM pin?"
    # output = " can reset the pin By ATM or by phone banking or via bank"
    output = chatbot(query)
    print(output)

    test_case = LLMTestCase(
        input= query,
        actual_output= output
        
    

    )

    metrics = GEval(

        name = "Answer Relevency",
        model = "gpt-4o-mini",
        evaluation_params=[
            # LLMTestParams.INPUT,
            SingleTurnParams.INPUT,
            # LLMTestParams.ACTUAL_OUTPUT
            SingleTurnParams.ACTUAL_OUTPUT
        ],
        criteria="The answer should be stright forward and relevent to the qeury asked by the user.",
        threshold= 0.8,
        evaluation_steps=[
            "Read the user query carefully.",
            "Read the chatbot response.",
            "Determine whether the response directly answer the query or not"
        ]
        

    )

    print(metrics.score)
    assert_test(test_case, [metrics])

    # deepeval test run AITesting/Deepeval/test_answerRelevency_Geval.py
