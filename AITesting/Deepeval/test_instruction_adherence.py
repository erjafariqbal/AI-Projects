# the model is whether following the user instruction or not?
from deepeval.test_case import LLMTestCase, SingleTurnParams
from deepeval.metrics import GEval
from deepeval import assert_test
from Chatbot.banking_chatbot import chatbot

def test_instruction_Adherence():
    query = "what is FD?. Explain this in 150 words"
    output = chatbot(query)
    print(output)

    test_case = LLMTestCase(
        input= query,
        actual_output= output
    )
    IA = GEval(
        name ="Instruction Adherence",
        model= "gpt-4o-mini",
        criteria= "Check whether the answer followed the user's instruction.",
        evaluation_params=[
            SingleTurnParams.INPUT,
            SingleTurnParams.ACTUAL_OUTPUT

        ],
        threshold=0.9,
        evaluation_steps=[
            "Check if the answer following the instruction given by the user",
            "if the instruction being not followed then reduce the score lower",
            "The output should strictly adhere to any format or length constraints in the instruction."
        ]


    )
    assert_test(test_case, [IA])