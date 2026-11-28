/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/zipmotor.json`.
 */
export type Zipmotor = {
  "address": "EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq",
  "metadata": {
    "name": "zipmotor",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Created with Anchor"
  },
  "instructions": [
    {
      "name": "acceptLease",
      "discriminator": [
        73,
        241,
        95,
        119,
        218,
        242,
        102,
        155
      ],
      "accounts": [
        {
          "name": "rider",
          "docs": [
            "The rider named in the offer. Pays rent for their record on first accept."
          ],
          "writable": true,
          "signer": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "financier",
          "relations": [
            "lease"
          ]
        },
        {
          "name": "mint",
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "riderRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "rider"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "price",
          "type": "u64"
        },
        {
          "name": "installment",
          "type": "u64"
        },
        {
          "name": "periodSecs",
          "type": "i64"
        },
        {
          "name": "graceSecs",
          "type": "i64"
        }
      ]
    },
    {
      "name": "allowMint",
      "discriminator": [
        240,
        28,
        240,
        70,
        124,
        240,
        245,
        225
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "allowedMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  108,
                  108,
                  111,
                  119,
                  101,
                  100,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "cancelOffer",
      "discriminator": [
        92,
        203,
        223,
        40,
        92,
        89,
        53,
        119
      ],
      "accounts": [
        {
          "name": "financier",
          "writable": true,
          "signer": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "titleMint",
          "writable": true
        },
        {
          "name": "titleVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "lease"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "titleTokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": []
    },
    {
      "name": "claimTitle",
      "discriminator": [
        11,
        41,
        203,
        165,
        46,
        41,
        27,
        95
      ],
      "accounts": [
        {
          "name": "caller",
          "docs": [
            "Anyone; pays for the rider's title token account if it does not exist yet. The token can",
            "only go to lease.rider, so calling this for someone else only helps them."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "rider",
          "relations": [
            "lease"
          ]
        },
        {
          "name": "financier",
          "writable": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "titleMint",
          "writable": true
        },
        {
          "name": "titleVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "lease"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "riderTitle",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "rider"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "titleTokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "closeLease",
      "discriminator": [
        255,
        18,
        132,
        70,
        221,
        92,
        32,
        155
      ],
      "accounts": [
        {
          "name": "financier",
          "writable": true,
          "signer": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "createLease",
      "discriminator": [
        158,
        42,
        229,
        17,
        202,
        87,
        68,
        148
      ],
      "accounts": [
        {
          "name": "financier",
          "writable": true,
          "signer": true
        },
        {
          "name": "rider"
        },
        {
          "name": "mint",
          "docs": [
            "Payment mint (SPL Token or Token-2022). The allowlist applies to this one only."
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "registeredFinancier",
          "docs": [
            "Only registered financiers may open offers (bounds VIN squatting and record farming)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  110,
                  97,
                  110,
                  99,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "financier"
              }
            ]
          }
        },
        {
          "name": "allowedMint",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  108,
                  108,
                  111,
                  119,
                  101,
                  100,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "vinHash"
              }
            ]
          }
        },
        {
          "name": "titleMint",
          "docs": [
            "Fresh keypair from the client. Becomes the bike's title token: Token-2022, decimals 0,",
            "close authority = lease PDA. One token is minted to the vault, then the mint authority",
            "is removed, so supply is fixed at 1. No freeze authority."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "titleVault",
          "docs": [
            "The lease PDA's associated token account for the title: the escrow."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "lease"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "titleTokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "vinHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "price",
          "type": "u64"
        },
        {
          "name": "installment",
          "type": "u64"
        },
        {
          "name": "periodSecs",
          "type": "i64"
        },
        {
          "name": "graceSecs",
          "type": "i64"
        }
      ]
    },
    {
      "name": "declineOffer",
      "discriminator": [
        204,
        98,
        121,
        232,
        122,
        145,
        35,
        96
      ],
      "accounts": [
        {
          "name": "rider",
          "signer": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "financier",
          "writable": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "titleMint",
          "writable": true
        },
        {
          "name": "titleVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "lease"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "titleTokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": []
    },
    {
      "name": "disallowMint",
      "discriminator": [
        75,
        176,
        193,
        187,
        34,
        158,
        118,
        121
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "allowedMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  108,
                  108,
                  111,
                  119,
                  101,
                  100,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "expireOffer",
      "discriminator": [
        161,
        133,
        120,
        51,
        0,
        201,
        224,
        248
      ],
      "accounts": [
        {
          "name": "caller",
          "docs": [
            "Anyone. Gains nothing but the freed VIN; rent goes to the financier who paid it."
          ],
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "financier",
          "writable": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "titleMint",
          "writable": true
        },
        {
          "name": "titleVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "lease"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "titleTokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        }
      ],
      "args": []
    },
    {
      "name": "initConfig",
      "discriminator": [
        23,
        235,
        115,
        232,
        168,
        96,
        1,
        231
      ],
      "accounts": [
        {
          "name": "admin",
          "docs": [
            "Must be the program's upgrade authority; becomes config.admin."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "program",
          "address": "EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "minPeriodSecs",
          "type": "i64"
        },
        {
          "name": "minGraceSecs",
          "type": "i64"
        },
        {
          "name": "maxInstallments",
          "type": "u32"
        },
        {
          "name": "offerTtlSecs",
          "type": "i64"
        }
      ]
    },
    {
      "name": "markDefault",
      "discriminator": [
        182,
        231,
        123,
        132,
        66,
        208,
        137,
        139
      ],
      "accounts": [
        {
          "name": "caller",
          "docs": [
            "Anyone may call this once the lease is past its grace window."
          ],
          "signer": true
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "riderRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease.rider",
                "account": "lease"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "payInstallment",
      "discriminator": [
        214,
        118,
        104,
        215,
        242,
        93,
        33,
        60
      ],
      "accounts": [
        {
          "name": "payer",
          "docs": [
            "Usually the rider; anyone (e.g. family) may pay on their behalf."
          ],
          "signer": true
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "riderRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  114,
                  105,
                  100,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "lease.rider",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "payerToken",
          "writable": true
        },
        {
          "name": "financierToken",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "reclaimTitle",
      "discriminator": [
        54,
        173,
        173,
        88,
        93,
        21,
        53,
        225
      ],
      "accounts": [
        {
          "name": "financier",
          "writable": true,
          "signer": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        },
        {
          "name": "titleMint",
          "writable": true
        },
        {
          "name": "titleVault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "lease"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "financierTitle",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "financier"
              },
              {
                "kind": "account",
                "path": "titleTokenProgram"
              },
              {
                "kind": "account",
                "path": "titleMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "titleTokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "registerFinancier",
      "discriminator": [
        200,
        47,
        113,
        39,
        235,
        193,
        234,
        194
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "financier"
        },
        {
          "name": "registeredFinancier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  110,
                  97,
                  110,
                  99,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "financier"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "revokeFinancier",
      "discriminator": [
        223,
        172,
        255,
        88,
        88,
        117,
        168,
        23
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "financier"
        },
        {
          "name": "registeredFinancier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  102,
                  105,
                  110,
                  97,
                  110,
                  99,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "financier"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "setImmobilized",
      "discriminator": [
        82,
        56,
        152,
        125,
        252,
        78,
        166,
        9
      ],
      "accounts": [
        {
          "name": "financier",
          "signer": true,
          "relations": [
            "lease"
          ]
        },
        {
          "name": "lease",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  115,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "lease.vinHash",
                "account": "lease"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "value",
          "type": "bool"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "allowedMint",
      "discriminator": [
        173,
        229,
        179,
        46,
        121,
        164,
        247,
        6
      ]
    },
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "lease",
      "discriminator": [
        14,
        103,
        218,
        61,
        248,
        234,
        105,
        84
      ]
    },
    {
      "name": "registeredFinancier",
      "discriminator": [
        211,
        13,
        134,
        11,
        199,
        120,
        115,
        74
      ]
    },
    {
      "name": "riderRecord",
      "discriminator": [
        19,
        64,
        136,
        122,
        196,
        168,
        115,
        131
      ]
    }
  ],
  "events": [
    {
      "name": "immobilizedSet",
      "discriminator": [
        130,
        208,
        196,
        223,
        36,
        80,
        42,
        28
      ]
    },
    {
      "name": "installmentPaid",
      "discriminator": [
        247,
        32,
        44,
        43,
        84,
        76,
        215,
        84
      ]
    },
    {
      "name": "leaseAccepted",
      "discriminator": [
        141,
        159,
        108,
        11,
        12,
        69,
        28,
        62
      ]
    },
    {
      "name": "leaseClosed",
      "discriminator": [
        75,
        156,
        130,
        204,
        31,
        95,
        218,
        182
      ]
    },
    {
      "name": "leaseCompleted",
      "discriminator": [
        194,
        61,
        116,
        231,
        250,
        125,
        89,
        59
      ]
    },
    {
      "name": "leaseDefaulted",
      "discriminator": [
        226,
        7,
        17,
        172,
        211,
        133,
        104,
        214
      ]
    },
    {
      "name": "leaseOffered",
      "discriminator": [
        194,
        163,
        184,
        225,
        179,
        30,
        10,
        158
      ]
    },
    {
      "name": "offerCancelled",
      "discriminator": [
        45,
        42,
        175,
        214,
        51,
        192,
        154,
        9
      ]
    },
    {
      "name": "offerDeclined",
      "discriminator": [
        195,
        156,
        18,
        179,
        108,
        88,
        18,
        3
      ]
    },
    {
      "name": "offerExpired",
      "discriminator": [
        50,
        165,
        49,
        70,
        32,
        186,
        35,
        229
      ]
    },
    {
      "name": "titleClaimed",
      "discriminator": [
        91,
        52,
        60,
        62,
        89,
        76,
        177,
        116
      ]
    },
    {
      "name": "titleReclaimed",
      "discriminator": [
        47,
        176,
        92,
        48,
        195,
        134,
        20,
        108
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidTerms",
      "msg": "Lease terms are invalid"
    },
    {
      "code": 6001,
      "name": "alreadyCompleted",
      "msg": "Lease is already completed"
    },
    {
      "code": 6002,
      "name": "notPastDue",
      "msg": "Lease is not past due yet"
    },
    {
      "code": 6003,
      "name": "notActive",
      "msg": "Lease is not active"
    },
    {
      "code": 6004,
      "name": "notOffered",
      "msg": "Lease is not an open offer"
    },
    {
      "code": 6005,
      "name": "termsMismatch",
      "msg": "Lease terms differ from what the rider accepted"
    },
    {
      "code": 6006,
      "name": "notLockable",
      "msg": "Lease can only be immobilized when defaulted or past due and grace"
    },
    {
      "code": 6007,
      "name": "overflow",
      "msg": "Arithmetic overflow"
    },
    {
      "code": 6008,
      "name": "notClosable",
      "msg": "Lease can only be closed once the title has left escrow (claimed or reclaimed)"
    },
    {
      "code": 6009,
      "name": "unsupportedMint",
      "msg": "Mint has a Token-2022 extension that can block or alter payments"
    },
    {
      "code": 6010,
      "name": "offerNotExpired",
      "msg": "Offer has not expired yet"
    },
    {
      "code": 6011,
      "name": "notUpgradeAuthority",
      "msg": "Signer is not the program upgrade authority"
    },
    {
      "code": 6012,
      "name": "titleNotClaimable",
      "msg": "Title can only be claimed from a completed lease that still holds it"
    },
    {
      "code": 6013,
      "name": "notRepossessable",
      "msg": "Title can only be reclaimed from a defaulted lease past the cure window"
    }
  ],
  "types": [
    {
      "name": "allowedMint",
      "docs": [
        "Exists while the admin lets new leases use this mint, at [allowed_mint, mint]."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "config",
      "docs": [
        "Program-wide settings, one per program at [config]. Created once by the upgrade authority."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "docs": [
              "Registers financiers and allowlists mints. Has no power over existing leases."
            ],
            "type": "pubkey"
          },
          {
            "name": "minPeriodSecs",
            "type": "i64"
          },
          {
            "name": "minGraceSecs",
            "type": "i64"
          },
          {
            "name": "maxInstallments",
            "docs": [
              "Upper bound on ceil(price / installment), i.e. payments one lease can record."
            ],
            "type": "u32"
          },
          {
            "name": "offerTtlSecs",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "immobilizedSet",
      "docs": [
        "Signal for an external tracker. Not enforcement: the program cannot stop a bike."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "value",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "installmentPaid",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "onTime",
            "type": "bool"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "nextDueTs",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "lease",
      "docs": [
        "One lease per bike. The PDA is seeded by the VIN hash, so a second",
        "financier cannot open a lease on the same bike: `init` fails.",
        "",
        "Layout change: `immobilized`, `offered_at`, `title_mint`, `title_in_escrow` were appended",
        "(8 + 220 bytes, was 8 + 178).",
        "Lease accounts written by the earlier program no longer deserialize."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "vinHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "installment",
            "type": "u64"
          },
          {
            "name": "periodSecs",
            "type": "i64"
          },
          {
            "name": "graceSecs",
            "type": "i64"
          },
          {
            "name": "paid",
            "type": "u64"
          },
          {
            "name": "nextDueTs",
            "docs": [
              "0 while Offered; set on accept."
            ],
            "type": "i64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "leaseStatus"
              }
            }
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "immobilized",
            "docs": [
              "Lock signal for an off-chain tracker on the bike. The program only records the",
              "financier's request; it enforces nothing on the vehicle."
            ],
            "type": "bool"
          },
          {
            "name": "offeredAt",
            "docs": [
              "When create_lease ran; expire_offer may close an Offered lease after config.offer_ttl_secs."
            ],
            "type": "i64"
          },
          {
            "name": "titleMint",
            "docs": [
              "Token-2022 mint of the bike's title token: supply 1, decimals 0, no mint or freeze",
              "authority, close authority = this lease PDA. Created by create_lease."
            ],
            "type": "pubkey"
          },
          {
            "name": "titleInEscrow",
            "docs": [
              "True while the token sits in the lease's vault (ATA of the lease PDA for title_mint).",
              "Set false only by claim_title (to the rider) or reclaim_title (to the financier)."
            ],
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "leaseAccepted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "nextDueTs",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "leaseClosed",
      "docs": [
        "`status` is the status at close: Completed (title claimed) or Repossessed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "leaseStatus"
              }
            }
          },
          {
            "name": "paid",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "leaseCompleted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "paid",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "leaseDefaulted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "nextDueTs",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "leaseOffered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "vinHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "installment",
            "type": "u64"
          },
          {
            "name": "periodSecs",
            "type": "i64"
          },
          {
            "name": "graceSecs",
            "type": "i64"
          },
          {
            "name": "titleMint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "leaseStatus",
      "docs": [
        "Borsh stores this as a one-byte index, so variants are append-only:",
        "Active = 0, Defaulted = 1, Completed = 2, Offered = 3, Repossessed = 4."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "defaulted"
          },
          {
            "name": "completed"
          },
          {
            "name": "offered"
          },
          {
            "name": "repossessed"
          }
        ]
      }
    },
    {
      "name": "offerCancelled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "offerDeclined",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "offerExpired",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "caller",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "registeredFinancier",
      "docs": [
        "Exists while the admin lets this key open new leases, at [financier, key]."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "riderRecord",
      "docs": [
        "Portable repayment history, readable by any financier. Only the rider creates it",
        "(in `accept_lease`), so nobody can attach a history to an address that never signed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "leasesCompleted",
            "type": "u32"
          },
          {
            "name": "onTime",
            "type": "u32"
          },
          {
            "name": "late",
            "type": "u32"
          },
          {
            "name": "defaults",
            "type": "u32"
          },
          {
            "name": "totalPaid",
            "docs": [
              "Raw sum across all mints and decimals; weigh per mint via the events, not this."
            ],
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "titleClaimed",
      "docs": [
        "The title token left escrow for lease.rider's associated token account."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "titleMint",
            "type": "pubkey"
          },
          {
            "name": "caller",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "titleReclaimed",
      "docs": [
        "The title token went back to the financier on repossession."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "lease",
            "type": "pubkey"
          },
          {
            "name": "rider",
            "type": "pubkey"
          },
          {
            "name": "financier",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "titleMint",
            "type": "pubkey"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "allowedMintSeed",
      "type": "bytes",
      "value": "[97, 108, 108, 111, 119, 101, 100, 95, 109, 105, 110, 116]"
    },
    {
      "name": "configSeed",
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "financierSeed",
      "type": "bytes",
      "value": "[102, 105, 110, 97, 110, 99, 105, 101, 114]"
    },
    {
      "name": "leaseSeed",
      "type": "bytes",
      "value": "[108, 101, 97, 115, 101]"
    },
    {
      "name": "maxTermSecs",
      "docs": [
        "Upper bound for period_secs and grace_secs (10 years). Keeps due-date arithmetic",
        "far from i64 overflow for any realistic number of payments."
      ],
      "type": "i64",
      "value": "316224000"
    },
    {
      "name": "riderSeed",
      "type": "bytes",
      "value": "[114, 105, 100, 101, 114]"
    }
  ]
};
