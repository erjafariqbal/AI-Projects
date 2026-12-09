from deepeval.test_case import LLMTestCase
from deepeval.metrics import FaithfulnessMetric, HallucinationMetric
from deepeval.evaluate import evaluate
from Chatbot.banking_chatbot import chatbot


retrieval_context =[
    "Reset ATM PIN using ATM machine",
    "ATM PIN can be reset using Mobile Banking",
    "Registered number is required for OTP Verification",
    "You can not connect with Customer support Team and follow the step as they suggest on call",
    
]

def test_FaithfulnessMetrics():
    query = "How to reset my ATM PIN.?"
    output = chatbot(query)
    print(output)

    test_case=LLMTestCase(
        input= query,
        actual_output= output,
        retrieval_context=retrieval_context
        
    )
    metrics =FaithfulnessMetric(
        threshold=0.8,
        model= "gpt-4o-mini"
    )
    evaluate([test_case], [metrics] )
    hal = HallucinationMetric(
        threshold= 0.2,
        model= "gpt-4o-mimi"
    )

    evaluate([test_case], [hal])
    

