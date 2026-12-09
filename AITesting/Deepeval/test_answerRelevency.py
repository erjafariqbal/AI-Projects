# Import the class from library  
"""
1. Import LLMTestCase from DeeepEval
2. Import Metrics
3.Import evaluation
4.Import chatbot

create an function 
pass input and output

Pass this input output inside testcase
Set the metrics and thereshold
evaluate input output metrics 


"""

from httpx2 import query
from deepeval.test_case import LLMTestCase
from deepeval.metrics import AnswerRelevancyMetric,GEval
from deepeval.evaluate import evaluate 
from Chatbot.banking_chatbot import chatbot


def test_answerRelevency():
    query = "How to reset ATM pin?"
    output = chatbot(query)
    print(output)

    test_case = LLMTestCase(

        input = query,
        actual_output= output

    )
    metrics = AnswerRelevancyMetric(
        threshold= 0.8,
        model= "gpt-4o-mini"
    )
    # metrics.measure(test_case)
    # print(metrics.score)

    result =evaluate([test_case],[metrics])
    # print(result)