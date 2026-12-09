from deepeval.test_case import LLMTestCase, SingleTurnParams
from deepeval.metrics import GEval
from deepeval.metrics import FaithfulnessMetric
from deepeval import assert_test
from Chatbot.banking_chatbot import chatbot

retrieval_context =[
    "Reset ATM PIN using ATM machine",
    "ATM PIN can be reset using Mobile Banking",
    "Registered number is required for OTP Verification",
    "You can connect with Customer support Team and follow the step as they suggest on call",
    "You need to visit nearest bank or bank bank branch and apply for the demond draft"
    
]

def test_faithFullness():

    query = "How to apply for demand draft?."
    output = chatbot(query)
    # print(output)

    test_case = LLMTestCase(
        input = query,
        actual_output= output,
        retrieval_context=retrieval_context
    )

    metrics = GEval(
        name = "Faithfulness",
        model= "gpt-4o-mini",
        evaluation_params=[
            SingleTurnParams.INPUT,
            SingleTurnParams.ACTUAL_OUTPUT,
            SingleTurnParams.RETRIEVAL_CONTEXT
            
        ],
        threshold= 0.8,
        criteria= "The response should only contain facts that are directly supported by the "
            "retrieval context, without adding outside information or contradicting it. "
            "Do NOT penalize the response for leaving out facts present in the context — "
            "missing facts are a completeness issue, not a faithfulness issue, and should "
            "not lower the score.",
        evaluation_steps=[
            "Read the retrieval context carefully.",
            "Break the chatbot response down into individual factual claims.",
            "For each claim, check only whether it is directly supported by the retrieval context.",
            "Flag only claims that add unsupported information or contradict the context.",
            "Do not reduce the score if the response omits facts from the context that it didn't need to answer the question."

        ],
        
        
    )
    print(metrics.score)
    assert_test(test_case, [metrics])

